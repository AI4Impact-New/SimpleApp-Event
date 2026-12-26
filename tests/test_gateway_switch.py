"""Unit tests for the Admin Portal NTT (PayIntelli) / Razorpay gateway toggle (S3-backed, zero DB changes)."""

import datetime
import io
import json
import uuid

from botocore.exceptions import ClientError
import pytest

from learning import handler, payments
from learning.validation import ApiError


ADMIN = {'id': str(uuid.uuid4()), 'sub': 'admin-sub', 'email': 'admin@example.invalid', 'name': 'Admin', 'admin': True}
STUDENT = {'id': str(uuid.uuid4()), 'sub': 'stu-sub', 'email': 'student@example.invalid', 'name': 'Student', 'admin': False}
NOW = datetime.datetime(2026, 12, 14, 12, 0, tzinfo=datetime.timezone.utc)


@pytest.fixture(autouse=True)
def _reset_gateway_cache():
    payments._gateway_cache = None
    yield
    payments._gateway_cache = None


class _FakeS3:
    def __init__(self):
        self.objects = {}

    def get_object(self, Bucket, Key):
        data = self.objects.get((Bucket, Key))
        if data is None:
            raise ClientError({'Error': {'Code': 'NoSuchKey', 'Message': 'Not found'}}, 'GetObject')
        return {'Body': io.BytesIO(data)}

    def put_object(self, Bucket, Key, Body, **kwargs):
        self.objects[(Bucket, Key)] = Body


def test_student_cannot_read_or_update_admin_gateway():
    with pytest.raises(ApiError) as e1:
        payments.admin_gateway(STUDENT)
    assert e1.value.status == 403
    with pytest.raises(ApiError) as e2:
        payments.set_active_provider(STUDENT, {'provider': 'razorpay'})
    assert e2.value.status == 403


def test_gateway_switch_persists_in_s3_and_routes_orders(monkeypatch):
    fake_s3 = _FakeS3()
    monkeypatch.setenv('CERTIFICATE_BUCKET', 'pilearn-certificates-qa')
    monkeypatch.setenv('RAZORPAY_ENABLED', 'true')
    monkeypatch.setenv('PAYINTELLI_ENABLED', 'true')

    monkeypatch.setattr(payments, '_gateway_s3', lambda: fake_s3)
    monkeypatch.setattr(payments, '_razorpay_credentials', lambda: {'mode': 'live', 'key_id': 'rzp_live_1', 'key_secret': 'rzp_sec'})
    monkeypatch.setattr(payments, 'payintelli_credentials', lambda: {'mode': 'test', 'api_key': 'pi_sec', 'client_id': '123'})

    # Default when both enabled and S3 key does not exist yet: PayIntelli
    initial = payments.admin_gateway(ADMIN)
    assert initial['active_provider'] == 'payintelli'
    assert initial['updated_at'] is None
    assert payments.resolve_provider() == 'payintelli'
    assert payments.available_providers() == ['payintelli']
    assert 'rzp_sec' not in str(initial) and 'pi_sec' not in str(initial)

    # Admin toggles seamlessly to Razorpay (stored in S3, zero DB calls)
    switched_rzp = payments.set_active_provider(ADMIN, {'provider': 'razorpay'})
    assert switched_rzp['active_provider'] == 'razorpay'
    assert switched_rzp['updated_at'] is not None
    stored = json.loads(fake_s3.objects[('pilearn-certificates-qa', '_config/payment-gateway.json')].decode())
    assert stored['active_provider'] == 'razorpay'

    # Simulate cold start clearing cache -> reads Razorpay from S3
    payments._gateway_cache = None
    assert payments.resolve_provider() == 'razorpay'
    assert payments.available_providers() == ['razorpay']
    assert payments.public_gateway() == {'active_provider': 'razorpay', 'available_providers': ['razorpay']}

    # Pending uninitiated order follows active switch; initiated order stays locked
    uninitiated = {
        'id': str(uuid.uuid4()), 'user_id': STUDENT['id'], 'course_id': str(uuid.uuid4()),
        'course_title': 'Applied AI', 'marked_price_paise': 11800, 'discount_bps': 0, 'discount_paise': 0,
        'total_paise': 11800, 'mode': 'live', 'status': 'pending', 'provider_order_id': None, 'provider_payment_id': None,
        'fee_installment_id': None, 'created_at': NOW,
    }
    resp_uninit = payments.response(uninitiated)
    assert resp_uninit['provider'] == 'razorpay' and resp_uninit['available_providers'] == ['razorpay']

    initiated_pi = {**uninitiated, 'provider_order_id': 'chk_existing_1'}
    resp_locked = payments.response(initiated_pi)
    assert resp_locked['provider'] == 'payintelli' and resp_locked['available_providers'] == ['payintelli']

    # Toggle back to NTT PayIntelli
    switched_pi = payments.set_active_provider(ADMIN, {'provider': 'payintelli'})
    assert switched_pi['active_provider'] == 'payintelli'
    assert payments.resolve_provider() == 'payintelli'


def test_cannot_switch_to_disabled_provider(monkeypatch):
    monkeypatch.setenv('RAZORPAY_ENABLED', 'false')
    monkeypatch.setenv('PAYINTELLI_ENABLED', 'true')
    monkeypatch.setattr(payments, 'payintelli_credentials', lambda: {'mode': 'test', 'api_key': 'pi', 'client_id': '1'})
    with pytest.raises(ApiError) as err:
        payments.set_active_provider(ADMIN, {'provider': 'razorpay'})
    assert err.value.status == 409


def test_handler_routes_gateway_endpoints(monkeypatch):
    monkeypatch.setattr(payments, 'public_gateway', lambda: {'active_provider': 'payintelli', 'available_providers': ['payintelli']})
    monkeypatch.setattr(payments, 'admin_gateway', lambda actor: {'active_provider': 'payintelli', 'providers': []})
    monkeypatch.setattr(payments, 'set_active_provider', lambda actor, body: {'active_provider': body['provider'], 'providers': []})
    monkeypatch.setattr(handler, '_actor', lambda event: ADMIN)

    r_pub = handler.handler({'rawPath': '/billing/gateway', 'httpMethod': 'GET'}, None)
    assert r_pub['statusCode'] == 200 and '"payintelli"' in r_pub['body']

    r_get = handler.handler({'rawPath': '/admin/billing/gateway', 'httpMethod': 'GET'}, None)
    assert r_get['statusCode'] == 200

    r_put = handler.handler({'rawPath': '/admin/billing/gateway', 'httpMethod': 'PUT', 'body': '{"provider":"razorpay"}'}, None)
    assert r_put['statusCode'] == 200 and '"razorpay"' in r_put['body']


def test_resolve_provider_respects_monkeypatched_enabled(monkeypatch):
    monkeypatch.delenv('RAZORPAY_ENABLED', raising=False)
    monkeypatch.delenv('PAYINTELLI_ENABLED', raising=False)
    monkeypatch.setattr(payments, 'enabled', lambda: True)
    assert payments.resolve_provider() == 'razorpay'
    assert payments.resolve_provider('razorpay') == 'razorpay'
    with pytest.raises(ApiError) as err:
        payments.resolve_provider('payintelli')
    assert err.value.status == 503


def test_create_scopes_pending_order_reuse_by_gateway(monkeypatch):
    from contextlib import contextmanager

    cid = str(uuid.uuid4())
    rid = str(uuid.uuid4())
    course = {
        'id': cid,
        'title': 'Applied AI',
        'marked_price_paise': 10000,
        'discount_bps': 0,
        'status': 'published',
        'archived': False,
    }
    captured_queries = []

    class _Cur:
        def __init__(self, steps):
            self.steps = list(steps)
            self._last = None

        def execute(self, sql, params=()):
            captured_queries.append((' '.join(sql.split()), params))
            self._last = self.steps.pop(0) if self.steps else None

        def fetchone(self):
            return self._last

    def fake_row(provider_order_id=None):
        return {
            'id': str(uuid.uuid4()),
            'request_id': rid,
            'user_id': STUDENT['id'],
            'course_id': cid,
            'course_title': 'Applied AI',
            'buyer_name': 'Student',
            'buyer_email': STUDENT['email'],
            'marked_price_paise': 11800,
            'discount_bps': 0,
            'discount_paise': 0,
            'total_paise': 11800,
            'mode': 'live',
            'status': 'pending',
            'provider_order_id': provider_order_id,
            'provider_payment_id': None,
            'fee_account_id': None,
            'fee_installment_id': None,
            'created_at': NOW,
            'expires_at': NOW + datetime.timedelta(days=7),
        }

    steps = [
        {'id': STUDENT['id'], 'name': 'Student', 'email': STUDENT['email']},
        None,  # pg_advisory_xact_lock
        None,  # request_id lookup
        None,  # pending lookup (Razorpay order_... filtered out in SQL!)
        course,
        None,  # course_registrations
        fake_row(None),  # INSERT RETURNING *
    ]
    cur = _Cur(steps)

    @contextmanager
    def _ctx():
        yield cur

    monkeypatch.setattr(payments, 'get_db_cursor', _ctx)
    monkeypatch.setattr(payments, 'execute_query', lambda *a, **k: None)
    monkeypatch.setattr(payments, 'available_providers', lambda: ['payintelli'])
    monkeypatch.setattr(payments, 'payintelli_credentials', lambda: {'mode': 'live', 'api_key': 'pi', 'client_id': '100003'})

    out = payments.create(STUDENT, {'course_id': cid, 'request_id': rid})
    assert out['provider'] == 'payintelli'
    assert out['available_providers'] == ['payintelli']
    pending_sql = next(q for q, _ in captured_queries if 'FROM payment_orders WHERE user_id=%s AND course_id=%s' in q)
    assert "LEFT(provider_order_id, 6)<>'order_'" in pending_sql

    # When Razorpay is active, pending SQL must exclude PayIntelli-initiated orders too.
    captured_queries.clear()
    cur_rzp = _Cur([
        {'id': STUDENT['id'], 'name': 'Student', 'email': STUDENT['email']},
        None,
        None,
        None,
        course,
        None,
        fake_row(None),
    ])
    monkeypatch.setattr(payments, 'get_db_cursor', lambda: contextmanager(lambda: (yield cur_rzp))())
    monkeypatch.setattr(payments, 'available_providers', lambda: ['razorpay'])
    monkeypatch.setattr(payments, 'credentials', lambda: {'mode': 'live', 'key_id': 'rzp_live_1', 'key_secret': 'sec'})
    monkeypatch.setattr(payments, 'checkout', lambda actor, oid, **kw: payments.response(fake_row('order_new1'), 'razorpay'))

    out_rzp = payments.create(STUDENT, {'course_id': cid, 'request_id': rid})
    assert out_rzp['provider'] == 'razorpay'
    pending_sql_rzp = next(q for q, _ in captured_queries if 'FROM payment_orders WHERE user_id=%s AND course_id=%s' in q)
    assert "LEFT(provider_order_id, 6)='order_'" in pending_sql_rzp


def test_pay_link_ignores_pending_order_from_other_gateway(monkeypatch):
    from contextlib import contextmanager
    from learning import fee_ledger

    aid = str(uuid.uuid4())
    cid = str(uuid.uuid4())
    rid = str(uuid.uuid4())
    old_rzp_order_id = str(uuid.uuid4())
    checked_out = []

    class _Cur:
        def __init__(self):
            self.inserted_oid = None
            self.steps = [
                None,  # mutation SELECT
                {'id': aid, 'user_id': STUDENT['id'], 'course_id': cid, 'course_title': 'Applied AI', 'mode': 'live', 'name': 'Student', 'email': STUDENT['email']},  # own
                [{'kind': 'payment', 'amount': 0}],  # _row totals fallback if needed
            ]
            self._mode = 'queue'
            self._one = None

        def execute(self, sql, params=()):
            q = ' '.join(sql.split())
            if q.startswith('SELECT request_id,response FROM'):
                self._one = None
            elif q.startswith('SELECT a.*,coalesce'):
                self._one = {'id': aid, 'user_id': STUDENT['id'], 'course_id': cid, 'course_title': 'Applied AI', 'mode': 'live', 'name': 'Student', 'email': STUDENT['email']}
            elif q.startswith('SELECT * FROM payment_orders WHERE fee_account_id=%s'):
                self._one = {'id': old_rzp_order_id, 'total_paise': 3000, 'provider_order_id': 'order_oldrzp', 'provider_payment_id': None}
            elif q.startswith('INSERT INTO payment_orders'):
                self.inserted_oid = params[0]
                self._one = None
            else:
                self._one = None

        def fetchone(self):
            return self._one

    cur = _Cur()

    @contextmanager
    def _ctx():
        yield cur

    monkeypatch.setattr(fee_ledger, 'get_db_cursor', _ctx)
    monkeypatch.setattr(fee_ledger, 'mutation', lambda *a: (rid, False, None))
    monkeypatch.setattr(fee_ledger, '_row', lambda *a: {'outstanding_paise': 9000, 'next_due': {'id': str(uuid.uuid4()), 'amount_paise': 3000}})
    monkeypatch.setattr(fee_ledger, 'audit', lambda *a: None)
    monkeypatch.setattr(fee_ledger, 'remember', lambda *a: None)
    monkeypatch.setattr(payments, 'enabled', lambda: True)
    monkeypatch.setattr(payments, 'active_provider', lambda: 'payintelli')
    monkeypatch.setattr(payments, 'active_credentials', lambda: {'mode': 'live', 'api_key': 'pi', 'client_id': '100003'})
    monkeypatch.setattr(payments, 'checkout', lambda actor, oid, as_admin=False: checked_out.append(oid) or {'id': oid, 'provider': 'payintelli'})

    res = fee_ledger.pay_link(ADMIN, aid, {'request_id': rid})
    assert cur.inserted_oid is not None
    assert cur.inserted_oid != old_rzp_order_id
    assert checked_out == [cur.inserted_oid]
    assert res['provider'] == 'payintelli'
