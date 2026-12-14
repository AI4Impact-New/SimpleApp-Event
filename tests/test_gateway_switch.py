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
