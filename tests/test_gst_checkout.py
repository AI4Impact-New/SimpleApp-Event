"""Unit tests for 18% GST tax calculation and tax-inclusive checkout payloads."""

import datetime
import uuid
from contextlib import contextmanager
from decimal import Decimal

import pytest

from learning import payments


UID = str(uuid.uuid4())
CID = str(uuid.uuid4())
OID = str(uuid.uuid4())
RID = str(uuid.uuid4())
ACTOR = {'id': UID, 'sub': UID, 'email': 'student@example.invalid', 'name': 'QA Student', 'role': 'student', 'admin': False}
NOW = datetime.datetime(2026, 12, 7, 10, 0, tzinfo=datetime.timezone.utc)


class _Cursor:
    def __init__(self, steps):
        self.steps = list(steps)
        self.queries = []
        self._last = None

    def execute(self, sql, params=None):
        self.queries.append((sql, params))
        if not self.steps:
            self._last = None
            return
        self._last = self.steps.pop(0)

    def fetchone(self):
        return self._last


def _patch_cursor(monkeypatch, steps):
    cur = _Cursor(steps)

    @contextmanager
    def fake_cursor(commit=True):
        yield cur

    monkeypatch.setattr(payments, 'get_db_cursor', fake_cursor)
    return cur


def test_create_course_order_adds_18_percent_gst_on_discounted_subtotal(monkeypatch):
    monkeypatch.setattr(payments, 'available_providers', lambda: ['razorpay'])
    monkeypatch.setattr(payments, 'credentials', lambda: {'enabled': True, 'mode': 'live', 'test_buyer_emails': []})
    monkeypatch.setattr(payments, 'execute_query', lambda sql, params=None, fetch=None: None)
    monkeypatch.setattr(payments, 'checkout', lambda actor, oid, **kw: payments.response(order_row))

    inserted = {}
    course_row = {
        'id': CID,
        'title': 'Applied AI Systems',
        'marked_price_paise': 5000000,
        'discount_bps': 1000,
        'status': 'published',
        'archived': False,
    }
    order_row = {
        'id': OID,
        'request_id': RID,
        'user_id': UID,
        'course_id': CID,
        'course_title': 'Applied AI Systems',
        'buyer_name': 'QA Student',
        'buyer_email': 'student@example.invalid',
        'marked_price_paise': 5000000,
        'discount_bps': 1000,
        'discount_paise': 500000,
        'tax_bps': 1800,
        'tax_paise': 810000,
        'total_paise': 5310000,
        'status': 'pending',
        'mode': 'live',
        'provider_order_id': None,
        'provider_payment_id': None,
        'fee_account_id': None,
        'created_at': NOW,
        'expires_at': NOW + datetime.timedelta(days=7),
    }

    # Sequence of cursor.execute calls inside create():
    # 0. SELECT id,name,email FROM users WHERE id=%s -> buyer
    # 1. SELECT pg_advisory_xact_lock(...) -> None
    # 2. SELECT * FROM payment_orders WHERE user_id=%s AND request_id=%s -> None
    # 3. SELECT * FROM payment_orders ... pending lookup -> None
    # 4. SELECT * FROM courses WHERE id=%s ... -> course_row
    # 5. SELECT 1 FROM course_registrations ... -> None
    # 6. INSERT INTO payment_orders(...) RETURNING * -> order_row
    cur = _patch_cursor(
        monkeypatch,
        [
            {'id': UID, 'name': 'QA Student', 'email': 'student@example.invalid'},
            None,
            None,
            None,
            course_row,
            None,
            order_row,
        ],
    )

    out = payments.create(ACTOR, {'course_id': CID, 'request_id': RID})
    assert out['marked_price_paise'] == 5000000
    assert out['discount_paise'] == 500000
    assert out['subtotal_paise'] == 4500000
    assert out['tax_bps'] == 1800
    assert out['tax_percentage'] == 18.0
    assert out['tax_paise'] == 810000
    assert out['total_paise'] == 5310000

    # Pending lookup must scope by tax_bps so pre-tax pending orders are not reused
    pending_sql, pending_params = cur.queries[3]
    assert 'tax_bps=%s' in pending_sql
    assert 1800 in pending_params

    insert_sql, insert_params = cur.queries[6]
    assert 'tax_bps,tax_paise,total_paise' in insert_sql
    inserted['params'] = insert_params
    assert inserted['params'][10:13] == (1800, 810000, 5310000)


def test_create_programme_plus_order_adds_18_percent_gst(monkeypatch):
    monkeypatch.setattr(payments, 'available_providers', lambda: ['razorpay'])
    monkeypatch.setattr(payments, 'credentials', lambda: {'enabled': True, 'mode': 'live', 'test_buyer_emails': []})
    monkeypatch.setattr(payments, 'execute_query', lambda sql, params=None, fetch=None: None)
    monkeypatch.setattr(payments, 'checkout', lambda actor, oid, **kw: payments.response(order_row))

    course_row = {
        'id': CID,
        'title': 'Applied AI Systems',
        'marked_price_paise': 5000000,
        'discount_bps': 0,
        'status': 'published',
        'archived': False,
    }
    order_row = {
        'id': OID,
        'request_id': RID,
        'user_id': UID,
        'course_id': CID,
        'course_title': 'Programme+ · Applied AI Systems',
        'buyer_name': 'QA Student',
        'buyer_email': 'student@example.invalid',
        'marked_price_paise': 2499900,
        'discount_bps': 0,
        'discount_paise': 0,
        'tax_bps': 1800,
        'tax_paise': 449982,
        'total_paise': 2949882,
        'status': 'pending',
        'mode': 'live',
        'provider_order_id': None,
        'provider_payment_id': None,
        'fee_account_id': None,
        'created_at': NOW,
        'expires_at': NOW + datetime.timedelta(days=7),
    }
    cur = _patch_cursor(
        monkeypatch,
        [
            {'id': UID, 'name': 'QA Student', 'email': 'student@example.invalid'},
            None,             # advisory lock
            None,             # request_id lookup
            None,             # pending lookup
            course_row,
            {'?column?': 1},  # has_course_reg
            None,             # no prior paid Programme+
            order_row,
        ],
    )
    out = payments.create(ACTOR, {'course_id': CID, 'request_id': RID, 'product_type': 'programme_plus'})
    assert out['total_paise'] == 2949882
    assert out['tax_paise'] == 449982
    _, insert_params = cur.queries[7]
    assert insert_params[10:13] == (1800, 449982, 2949882)


def test_checkout_sends_tax_inclusive_amount_to_razorpay_and_payintelli(monkeypatch):
    order_row = {
        'id': OID,
        'request_id': RID,
        'user_id': UID,
        'course_id': CID,
        'course_title': 'Applied AI Systems',
        'buyer_name': 'QA Student',
        'buyer_email': 'student@example.invalid',
        'marked_price_paise': 5000000,
        'discount_bps': 1000,
        'discount_paise': 500000,
        'tax_bps': 1800,
        'tax_paise': 810000,
        'total_paise': 5310000,
        'status': 'pending',
        'mode': 'live',
        'provider_order_id': None,
        'provider_payment_id': None,
        'fee_account_id': None,
        'created_at': NOW,
        'expires_at': NOW + datetime.timedelta(days=7),
        'server_now': NOW,
    }
    monkeypatch.setattr(payments, 'available_providers', lambda: ['razorpay', 'payintelli'])
    monkeypatch.setattr(payments, 'resolve_provider', lambda requested=None: requested or 'razorpay')
    monkeypatch.setattr(payments, 'execute_query', lambda sql, params=None, fetch=None: order_row if 'FROM payment_orders' in str(sql) else None)

    # 1. Razorpay checkout sends tax-inclusive total_paise (5310000)
    monkeypatch.setattr(payments, 'credentials', lambda: {'enabled': True, 'mode': 'live', 'key_id': 'rzp_live_1', 'key_secret': 'sec', 'webhook_secret': 'wh', 'test_buyer_emails': []})
    rzp_calls = []

    def fake_provider(method, path, body=None):
        rzp_calls.append((method, path, body))
        if method == 'GET' and path.startswith('orders?'):
            return {'items': []}
        if method == 'POST' and path == 'orders':
            return {**body, 'id': 'order_taxed123'}
        raise AssertionError((method, path))

    monkeypatch.setattr(payments, 'provider', fake_provider)
    _patch_cursor(monkeypatch, [order_row, {**order_row, 'provider_order_id': 'order_taxed123'}])
    rzp_checkout = payments.checkout(ACTOR, OID, provider_name='razorpay')
    assert rzp_calls[1][2]['amount'] == 5310000
    assert rzp_checkout['checkout']['amount'] == 5310000

    # 2. PayIntelli checkout sends tax-inclusive amount in both transaction.amount and products[0]
    monkeypatch.setattr(payments, 'payintelli_credentials', lambda: {
        'enabled': True, 'mode': 'live', 'environment': 'PRODUCTION', 'client_id': 'c1', 'base_url': 'https://pay.example.invalid',
        'public_key': 'pub', 'private_key': 'priv', 'callback_url': 'https://cb.example.invalid',
        'return_url': 'https://ret.example.invalid', 'webhook_url': 'https://api.example.invalid/webhooks/payintelli',
        'checkout_page_url': 'https://learn.example.invalid/checkout', 'product_id': '1', 'currency': 'INR',
        'culture': 'en', 'test_buyer_emails': [], 'timeout_seconds': 5,
    })
    monkeypatch.setattr(
        payments,
        'execute_query',
        lambda sql, params=None, fetch=None: (
            order_row if 'FROM payment_orders' in str(sql)
            else {'id': UID, 'name': 'QA Student', 'email': 'student@example.invalid', 'phone': '+919876543210'} if 'FROM users' in str(sql)
            else {'slug': 'applied-ai'} if 'FROM courses' in str(sql)
            else None
        ),
    )
    pi_payloads = []
    monkeypatch.setattr(payments, 'payintelli_request', lambda method, path, data=None, config=None: (pi_payloads.append(data), {'checkoutId': 'chk_taxed123', 'checkoutUrl': 'https://pay.example.invalid/chk_taxed123'})[1])
    _patch_cursor(monkeypatch, [order_row, order_row, {'id': UID, 'name': 'QA Student', 'email': 'student@example.invalid', 'phone': '+919876543210'}, {'slug': 'applied-ai'}, {**order_row, 'provider_order_id': 'chk_taxed123'}])
    pi_checkout = payments.checkout(ACTOR, OID, provider_name='payintelli')
    assert Decimal(str(pi_payloads[0]['transaction']['amount'])) == Decimal('53100.00')
    assert pi_payloads[0]['products'][0]['totalAmount'] == 5310000
    assert pi_checkout['payintelli']['checkoutId'] == 'chk_taxed123'
