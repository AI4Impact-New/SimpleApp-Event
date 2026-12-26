"""Unit tests for Admin Portal full and partial Razorpay refunds."""

from contextlib import contextmanager
import datetime
import io
import json
from urllib.error import HTTPError
import uuid

import pytest

from learning import handler, payments
from learning.validation import ApiError


ADMIN = {'id': str(uuid.uuid4()), 'sub': 'admin-sub', 'email': 'admin@example.invalid', 'name': 'Admin', 'admin': True}
STUDENT = {'id': str(uuid.uuid4()), 'sub': 'stu-sub', 'email': 'student@example.invalid', 'name': 'Student', 'admin': False}
NOW = datetime.datetime(2026, 12, 14, 12, 0, tzinfo=datetime.timezone.utc)
OID = str(uuid.uuid4())
CID = str(uuid.uuid4())
UID = STUDENT['id']


class _FakeCursor:
    def __init__(self, row, registrations=None):
        self.row = dict(row) if row is not None else None
        self.registrations = dict(registrations or {})
        self.notifications = []
        self._one = None

    def execute(self, sql, params=()):
        q = ' '.join(sql.split())
        if q.startswith('SELECT * FROM payment_orders WHERE id=%s FOR UPDATE'):
            self._one = dict(self.row) if self.row and params[0] == self.row['id'] else None
        elif q.startswith('UPDATE payment_orders SET status=%s,provider_payment_id=%s,refunded_paise=%s'):
            status, pid, refunded, oid = params
            self.row['status'] = status
            self.row['provider_payment_id'] = pid
            self.row['refunded_paise'] = refunded
            self._one = dict(self.row)
        elif q.startswith("UPDATE course_registrations SET status='dropped'"):
            uid, cid, _source = params
            if (uid, cid) in self.registrations:
                self.registrations[(uid, cid)] = 'dropped'
            self._one = None
        elif q.startswith('INSERT INTO course_registrations'):
            self.registrations[(params[1], params[2])] = 'registered'
            self._one = None
        elif q.startswith('INSERT INTO learner_notifications'):
            self.notifications.append(params)
            self._one = None
        else:
            self._one = None

    def fetchone(self):
        return self._one


def _patch_db(monkeypatch, cur):
    @contextmanager
    def _ctx():
        yield cur

    monkeypatch.setattr(payments, 'get_db_cursor', _ctx)
    from learning import fee_ledger
    monkeypatch.setattr(fee_ledger, 'linked_plan', lambda _cur, _row: None)


def _sample_order(**overrides):
    row = {
        'id': OID,
        'user_id': UID,
        'course_id': CID,
        'course_title': 'Applied AI',
        'buyer_name': 'QA Learner',
        'buyer_email': 'student@example.invalid',
        'marked_price_paise': 10000,
        'discount_bps': 0,
        'discount_paise': 0,
        'total_paise': 11800,
        'refunded_paise': 0,
        'mode': 'live',
        'status': 'paid',
        'demo': False,
        'provider_order_id': 'order_Rzp123',
        'provider_payment_id': 'pay_Rzp456',
        'fee_account_id': None,
        'fee_installment_id': None,
        'created_by': ADMIN['id'],
        'created_at': NOW,
    }
    row.update(overrides)
    return row


def test_student_cannot_refund_order():
    with pytest.raises(ApiError) as exc:
        payments.refund(STUDENT, OID, {'request_id': str(uuid.uuid4())})
    assert exc.value.status == 403


def test_refund_validation_and_state_guards(monkeypatch):
    monkeypatch.setattr(payments, 'credentials', lambda: {'mode': 'live', 'key_id': 'rzp_live_1', 'key_secret': 'sec'})
    rid = str(uuid.uuid4())

    with pytest.raises(ApiError) as e_bad:
        payments.refund(ADMIN, OID, {'request_id': rid, 'amount_paise': 0})
    assert e_bad.value.status == 400

    with pytest.raises(ApiError) as e_unk:
        payments.refund(ADMIN, OID, {'request_id': rid, 'extra': 1})
    assert e_unk.value.status == 400

    cur_demo = _FakeCursor(_sample_order(demo=True))
    _patch_db(monkeypatch, cur_demo)
    with pytest.raises(ApiError) as e_demo:
        payments.refund(ADMIN, OID, {'request_id': rid})
    assert e_demo.value.status == 409

    monkeypatch.setattr(payments, 'payintelli_enabled', lambda: True)
    monkeypatch.setattr(payments, 'payintelli_credentials', lambda: {'mode': 'live', 'api_base_url': 'https://checkout-api-dev.payintelli.com', 'api_key': 'che_k', 'payment_api_key': 'shared_pay_secret', 'client_id': '100003'})
    cur_pi = _FakeCursor(_sample_order(provider_order_id='chk_1', provider_payment_id='pi_tx1'))
    _patch_db(monkeypatch, cur_pi)
    with pytest.raises(ApiError) as e_pi:
        payments.refund(ADMIN, OID, {'request_id': rid})
    assert e_pi.value.status == 409 and 'PayIntelli' in str(e_pi.value)

    cur_over = _FakeCursor(_sample_order(refunded_paise=10000))
    _patch_db(monkeypatch, cur_over)
    with pytest.raises(ApiError) as e_over:
        payments.refund(ADMIN, OID, {'request_id': rid, 'amount_paise': 2000})
    assert e_over.value.status == 409


def test_partial_then_full_refund_and_idempotent_retry(monkeypatch):
    cur = _FakeCursor(_sample_order(), registrations={(UID, CID): 'registered'})
    _patch_db(monkeypatch, cur)
    monkeypatch.setattr(payments, 'credentials', lambda: {'mode': 'live', 'key_id': 'rzp_live_1', 'key_secret': 'sec'})

    razorpay_refunds = []
    post_calls = []

    def fake_provider(method, path, data=None):
        if method == 'GET' and path.startswith('payments/pay_Rzp456/refunds'):
            return {'items': list(razorpay_refunds)}
        if method == 'POST' and path == 'payments/pay_Rzp456/refund':
            post_calls.append(data)
            ref = {
                'id': f'rfnd_{len(razorpay_refunds) + 1}',
                'amount': data['amount'],
                'notes': data['notes'],
                'status': 'processed',
            }
            razorpay_refunds.append(ref)
            return ref
        raise AssertionError(f'Unexpected provider call: {method} {path}')

    monkeypatch.setattr(payments, 'provider', fake_provider)

    # 1. Partial refund of ₹50.00 (5000 paise)
    r1_id = str(uuid.uuid4())
    part = payments.refund(ADMIN, OID, {'request_id': r1_id, 'amount_paise': 5000, 'reason': 'Batch shift credit'})
    assert part['status'] == 'partially_refunded'
    assert part['refunded_paise'] == 5000
    assert cur.registrations[(UID, CID)] == 'registered'
    assert post_calls[0]['amount'] == 5000
    assert post_calls[0]['notes']['reason'] == 'Batch shift credit'
    assert post_calls[0]['notes']['request_id'] == r1_id

    # 2. Retry with the SAME request_id -> must NOT issue a second Razorpay refund
    retry = payments.refund(ADMIN, OID, {'request_id': r1_id, 'amount_paise': 5000, 'reason': 'Batch shift credit'})
    assert retry['status'] == 'partially_refunded'
    assert retry['refunded_paise'] == 5000
    assert len(post_calls) == 1

    # 3. Full refund of remaining ₹68.00 (omitting amount_paise defaults to remaining) -> revokes course access
    r2_id = str(uuid.uuid4())
    full = payments.refund(ADMIN, OID, {'request_id': r2_id})
    assert full['status'] == 'refunded'
    assert full['refunded_paise'] == 11800
    assert cur.registrations[(UID, CID)] == 'dropped'
    assert post_calls[1]['amount'] == 6800


def test_razorpay_error_description_is_surfaced(monkeypatch):
    monkeypatch.setattr(payments, '_razorpay_credentials', lambda: {'mode': 'live', 'key_id': 'rzp_live_1', 'key_secret': 'topsecret'})
    monkeypatch.setattr(payments, 'credentials', payments._razorpay_credentials)

    def fake_urlopen(req, timeout=8):
        body = json.dumps({'error': {'code': 'BAD_REQUEST_ERROR', 'description': 'Your account does not have sufficient balance to process this refund'}}).encode()
        raise HTTPError(req.full_url, 400, 'Bad Request', hdrs={}, fp=io.BytesIO(body))

    monkeypatch.setattr(payments, 'urlopen', fake_urlopen)
    with pytest.raises(ApiError) as exc:
        payments.provider('POST', 'payments/pay_123/refund', {'amount': 500})
    assert exc.value.status == 409
    assert 'sufficient balance' in str(exc.value)
    assert 'topsecret' not in str(exc.value)


def test_handler_dispatches_admin_refund_route(monkeypatch):
    called = {}
    monkeypatch.setattr(handler, '_actor', lambda _e: ADMIN)
    monkeypatch.setattr(payments, 'refund', lambda actor, oid, body: called.update(actor=actor, oid=oid, body=body) or {'id': oid, 'status': 'refunded'})

    resp = handler.handler({
        'rawPath': f'/admin/billing/orders/{OID}/refund',
        'httpMethod': 'POST',
        'body': json.dumps({'request_id': str(uuid.uuid4()), 'amount_paise': 1000}),
    }, None)
    assert resp['statusCode'] == 200
    assert called['oid'] == OID
    assert called['body']['amount_paise'] == 1000


def test_payintelli_full_refund_calls_merchant_refunds_api(monkeypatch):
    cur = _FakeCursor(
        _sample_order(provider_order_id='1579361622744735744', provider_payment_id='11000001272073'),
        registrations={(UID, CID): 'registered'},
    )
    _patch_db(monkeypatch, cur)
    monkeypatch.setattr(payments, 'payintelli_enabled', lambda: True)
    monkeypatch.setattr(payments, 'payintelli_credentials', lambda: {
        'mode': 'live',
        'api_base_url': 'https://checkout-api-dev.payintelli.com',
        'payment_api_base_url': 'https://payment-api-dev.payintelli.com',
        'api_key': 'CHE_DEV_checkout_only',
        'payment_api_key': 'PAY_DEV_payment_refund',
        'client_id': '100003',
    })

    captured = {}

    class _FakeResp:
        def __init__(self, body):
            self._body = json.dumps(body).encode('utf-8')

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return self._body

    def fake_urlopen(req, timeout=10):
        captured['url'] = req.full_url
        captured['headers'] = {k.lower(): v for k, v in req.header_items()}
        captured['body'] = json.loads(req.data.decode('utf-8'))
        return _FakeResp({
            'success': True,
            'message': 'success',
            'data': {
                'refundId': '1580000000000000001',
                'sessionId': '1579361622744735744',
                'transactionId': '1579362307477446656',
                'status': 'SUCCEEDED',
            },
        })

    monkeypatch.setattr(payments, 'urlopen', fake_urlopen)
    rid = str(uuid.uuid4())
    res = payments.refund(ADMIN, OID, {'request_id': rid, 'amount_paise': 11800, 'reason': 'Student withdrew'})

    assert captured['url'] == 'https://payment-api-dev.payintelli.com/en/api/v1/payments/refunds'
    assert captured['headers']['pi-api-key'] == 'PAY_DEV_payment_refund'
    assert captured['headers']['pi-client-id'] == '100003'
    assert captured['headers']['pi-correlation-id'] == rid
    assert captured['body'] == {'sessionId': '1579361622744735744', 'reason': 'Student withdrew'}
    assert res['status'] == 'refunded'
    assert res['refunded_paise'] == 11800
    assert cur.registrations[(UID, CID)] == 'dropped'


def test_payintelli_rejects_partial_and_handles_multi_webhook_keys(monkeypatch):
    cur = _FakeCursor(
        _sample_order(
            status='paid',
            provider_order_id='1579361622744735744',
            provider_payment_id='1579362307477446656',
        ),
        registrations={(UID, CID): 'registered'},
    )
    _patch_db(monkeypatch, cur)
    monkeypatch.setattr(payments, 'payintelli_enabled', lambda: True)
    monkeypatch.setattr(payments, 'payintelli_credentials', lambda: {
        'mode': 'live',
        'api_base_url': 'https://checkout-api-dev.payintelli.com',
        'payment_api_base_url': 'https://payment-api-dev.payintelli.com',
        'api_key': 'CHE_DEV_checkout_only',
        'payment_api_key': 'PAY_DEV_payment_refund',
        'webhook_secret': 'wh_sec',
        'webhook_api_keys': ['key_primary', 'key_secondary'],
        'client_id': '100003',
    })

    rid = str(uuid.uuid4())
    with pytest.raises(ApiError) as e_part:
        payments.refund(ADMIN, OID, {'request_id': rid, 'amount_paise': 5000})
    assert e_part.value.status == 409 and 'full refund' in str(e_part.value).lower()

    monkeypatch.setattr(payments, 'payintelli_request', lambda *a, **kw: {'status': 'PENDING'})
    with pytest.raises(ApiError) as e_pend:
        payments.refund(ADMIN, OID, {'request_id': rid})
    assert e_pend.value.status == 409 and 'pending' in str(e_pend.value).lower()
    assert cur.row['status'] == 'paid'

    import hashlib, hmac
    body = json.dumps({'event': 'PAYMENT_COMPLETED', 'checkoutId': '1579361622744735744', 'transactionId': '1579362307477446656', 'status': 'SUCCESS'})
    sig = 'sha256=' + hmac.new(b'wh_sec', body.encode(), hashlib.sha256).hexdigest()
    monkeypatch.setattr(payments, 'execute_query', lambda *a, **kw: {'body_sha256': hashlib.sha256(body.encode()).hexdigest()})
    assert payments.payintelli_webhook({'body': body, 'headers': {'pi-api-key': 'key_secondary', 'pi-signature': sig}}) == {'received': True, 'duplicate': True}
    with pytest.raises(ApiError) as bad_wh:
        payments.payintelli_webhook({'body': body, 'headers': {'pi-api-key': 'wrong_key', 'pi-signature': sig}})
    assert bad_wh.value.status == 401


def test_fee_ledger_refunded_paise_ntt_capture_label_and_dedup(monkeypatch):
    from learning import fee_ledger

    aid = str(uuid.uuid4())
    oid = str(uuid.uuid4())
    acct = {
        'id': aid,
        'user_id': UID,
        'course_id': CID,
        'course_title': 'Applied AI',
        'name': 'QA Learner',
        'email': 'student@example.invalid',
        'total_paise': 11800,
        'billed_on': datetime.date(2026, 12, 14),
        'mode': 'test',
    }
    raw_entries = [
        {'id': 'e1', 'kind': 'payment', 'amount_paise': 11800, 'payment_order_id': oid, 'reference': '1579362307477446656', 'note': 'Verified Razorpay capture'},
        {'id': 'e2', 'kind': 'payment', 'amount_paise': 11800, 'payment_order_id': oid, 'reference': 'pi_1579361622744735744', 'note': 'Verified Razorpay capture'},
        {'id': 'e3', 'kind': 'refund', 'amount_paise': -11800, 'payment_order_id': oid, 'reference': '1579362307477446656', 'note': 'Verified cumulative refund'},
        {'id': 'e4', 'kind': 'fee_adjustment', 'amount_paise': -11800, 'payment_order_id': oid, 'reference': '1579362307477446656', 'note': 'Refund reduces agreed fee'},
    ]
    orders = [
        {'id': oid, 'status': 'refunded', 'total_paise': 11800, 'refunded_paise': 11800, 'provider_order_id': '1579361622744735744', 'provider_payment_id': '1579362307477446656', 'created_at': NOW},
    ]

    class _DetailCur:
        def __init__(self):
            self._rows = []

        def execute(self, sql, params=()):
            q = ' '.join(sql.split())
            if 'GROUP BY kind' in q:
                self._rows = [{'kind': 'payment', 'amount': 11800}, {'kind': 'refund', 'amount': -11800}, {'kind': 'fee_adjustment', 'amount': -11800}]
            elif 'FROM fee_entries WHERE account_id=%s' in q:
                self._rows = raw_entries
            elif 'FROM payment_orders WHERE fee_account_id=%s' in q:
                self._rows = orders
            else:
                self._rows = []

        def fetchall(self):
            return list(self._rows)

        def fetchone(self):
            return self._rows[0] if self._rows else None

    @contextmanager
    def _ctx():
        yield _DetailCur()

    monkeypatch.setattr(fee_ledger, 'get_db_cursor', _ctx)
    monkeypatch.setattr(fee_ledger, 'own', lambda cur, actor, _aid: acct)
    monkeypatch.setattr(fee_ledger, '_schedule', lambda cur, _aid, asof: [])

    res = fee_ledger.detail(ADMIN, aid)
    assert res['refunded_paise'] == 11800
    assert res['billed_paise'] == 0 and res['paid_paise'] == 0
    assert [e['id'] for e in res['entries']] == ['e1', 'e3', 'e4']
    assert res['entries'][0]['note'] == 'Verified NTT (PayIntelli) capture'

    with pytest.raises(ApiError) as bad_provider:
        fee_ledger.report(ADMIN, {'provider': 'stripe'})
    assert bad_provider.value.status == 400


def test_fee_ledger_report_omits_mode_filter_when_unspecified(monkeypatch):
    from learning import fee_ledger

    seen_sql = []

    class _ReportCur:
        def __init__(self):
            self._one = {'n': 0}
            self._all = []

        def execute(self, sql, params=()):
            q = ' '.join(sql.split())
            seen_sql.append((q, params))
            self._all = []
            self._one = {'n': 0}

        def fetchall(self):
            return list(self._all)

        def fetchone(self):
            return dict(self._one)

    @contextmanager
    def _ctx():
        yield _ReportCur()

    monkeypatch.setattr(fee_ledger, 'get_db_cursor', _ctx)
    monkeypatch.setattr(fee_ledger, 'mode', lambda value=None: value or 'live')

    # Unfiltered (All gateways, no mode param) must query across both test and live modes
    res_all = fee_ledger.report(ADMIN, {})
    assert res_all['mode'] == 'live'
    acct_sql_all = next(q for q, _ in seen_sql if 'FROM fee_accounts a JOIN users u' in q)
    assert 'a.mode=%s' not in acct_sql_all
    expired_sql_all = next(q for q, _ in seen_sql if "status='pending' AND expires_at<" in q)
    assert 'mode=%s' not in expired_sql_all

    # Explicit ?mode=test must still filter strictly by mode
    seen_sql.clear()
    res_test = fee_ledger.report(ADMIN, {'mode': 'test'})
    assert res_test['mode'] == 'test'
    acct_sql_test = next(q for q, _ in seen_sql if 'FROM fee_accounts a JOIN users u' in q)
    assert 'a.mode=%s' in acct_sql_test


def test_payintelli_request_retries_transient_503_and_checkout_ignores_status_502(monkeypatch):
    attempts = []

    class _Resp:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return json.dumps({'data': {'checkoutId': 'chk_ok', 'checkoutUrl': 'https://pay.example/chk_ok'}}).encode()

    def fake_urlopen(req, timeout=10):
        attempts.append(req.full_url)
        if len(attempts) == 1:
            raise HTTPError(req.full_url, 503, 'Service Unavailable', hdrs={}, fp=io.BytesIO(b'{}'))
        return _Resp()

    monkeypatch.setattr(payments, 'urlopen', fake_urlopen)
    monkeypatch.setattr(payments.time, 'sleep', lambda _s: None)
    cfg = {'mode': 'test', 'api_base_url': 'https://checkout-api-dev.payintelli.com', 'api_key': 'k', 'client_id': '100003', 'environment': 'development', 'webhook_url': 'https://api.example/webhooks/payintelli'}
    data = payments.payintelli_request('POST', '/en/api/v1/checkout/create', {'a': 1}, config=cfg)
    assert data['checkoutId'] == 'chk_ok'
    assert len(attempts) == 2

    # If status pre-check hits 502, _payintelli_checkout logs warning and creates a fresh session instead of crashing
    order = _sample_order(provider_order_id='chk_old', provider_payment_id=None, mode='test', status='pending', expires_at=NOW + datetime.timedelta(hours=1), server_now=NOW)

    class _Cur:
        def __init__(self):
            self._one = None

        def execute(self, sql, params=()):
            q = ' '.join(sql.split())
            if 'FROM payment_orders WHERE id=%s FOR UPDATE' in q:
                self._one = dict(order)
            elif q.startswith('UPDATE payment_orders SET provider_order_id=%s'):
                order['provider_order_id'] = params[0]
                self._one = dict(order)
            elif 'FROM users WHERE id=%s' in q:
                self._one = {'name': 'QA', 'email': 'student@example.invalid', 'phone': '9999999999', 'address': 'Hyd', 'postal_code': '500001', 'city': 'Hyd', 'state': 'TS'}
            elif 'FROM courses WHERE id=%s' in q:
                self._one = {'slug': 'applied-ai'}
            else:
                self._one = None

        def fetchone(self):
            return self._one

    @contextmanager
    def _ctx():
        yield _Cur()

    monkeypatch.setattr(payments, 'get_db_cursor', _ctx)
    monkeypatch.setattr(payments, '_reconcile_payintelli_order', lambda *a: (_ for _ in ()).throw(ApiError(502, 'temporary')))
    monkeypatch.setattr(payments, 'payintelli_request', lambda *a, **kw: {'checkoutId': 'chk_fresh', 'checkoutUrl': 'https://pay.example/chk_fresh'})
    res = payments._payintelli_checkout(order, cfg)
    assert res['payintelli']['checkoutId'] == 'chk_fresh'


def test_payintelli_refund_falls_back_to_txn_id_and_explains_missing_session(monkeypatch):
    monkeypatch.setattr(payments, 'payintelli_enabled', lambda: True)
    monkeypatch.setattr(payments, 'payintelli_credentials', lambda: {
        'mode': 'live',
        'api_base_url': 'https://checkout-api-dev.payintelli.com',
        'payment_api_base_url': 'https://payment-api-dev.payintelli.com',
        'api_key': 'k',
        'payment_api_key': 'pk',
        'client_id': '100003',
    })

    # 1. Numeric transactionId distinct from sessionId -> retries with transactionId after session not found
    cur1 = _FakeCursor(
        _sample_order(provider_order_id='1579361622744735744', provider_payment_id='1579362307477446656'),
        registrations={(UID, CID): 'registered'},
    )
    _patch_db(monkeypatch, cur1)
    sent_payloads = []

    def fake_req_fallback(method, path, payload, **kw):
        sent_payloads.append(dict(payload))
        if 'sessionId' in payload:
            raise ApiError(409, 'Payment session not found')
        return {'status': 'SUCCEEDED'}

    monkeypatch.setattr(payments, 'payintelli_request', fake_req_fallback)
    res = payments.refund(ADMIN, OID, {'request_id': str(uuid.uuid4())})
    assert res['status'] == 'refunded'
    assert sent_payloads == [{'sessionId': '1579361622744735744'}, {'transactionId': '1579362307477446656'}]

    # 2. Synthetic pi_<sessionId> (no separate transactionId) -> clear actionable hint
    cur2 = _FakeCursor(_sample_order(provider_order_id='1579361622744735744', provider_payment_id='pi_1579361622744735744'))
    _patch_db(monkeypatch, cur2)

    def fake_req_missing(method, path, payload, **kw):
        raise ApiError(409, 'Payment session not found')

    monkeypatch.setattr(payments, 'payintelli_request', fake_req_missing)
    with pytest.raises(ApiError) as err:
        payments.refund(ADMIN, OID, {'request_id': str(uuid.uuid4())})
    assert err.value.status == 409
    assert '1579361622744735744' in str(err.value)
    assert 'PAYINTELLI_PAYMENT_BASE_URL' in str(err.value)
