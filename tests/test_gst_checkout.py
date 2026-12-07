"""Unit tests for 18% GST tax calculation and tax-inclusive checkout without DB schema changes."""

import datetime
import uuid
from contextlib import contextmanager
from decimal import Decimal

import pytest

from learning import billing, payments


UID = str(uuid.uuid4())
CID = str(uuid.uuid4())
OID = str(uuid.uuid4())
RID = str(uuid.uuid4())
ACTOR = {'id': UID, 'sub': UID, 'email': 'student@example.invalid', 'name': 'QA Student', 'role': 'student', 'admin': False}
BEFORE_GST = datetime.datetime(2026, 12, 7, 10, 0, tzinfo=datetime.timezone.utc)
AFTER_GST = datetime.datetime(2026, 12, 7, 13, 30, tzinfo=datetime.timezone.utc)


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


def test_create_course_order_stores_gst_inclusive_total_using_existing_columns(monkeypatch):
    monkeypatch.setattr(payments, 'available_providers', lambda: ['razorpay'])
    monkeypatch.setattr(payments, 'credentials', lambda: {'enabled': True, 'mode': 'live', 'test_buyer_emails': []})
    monkeypatch.setattr(payments, 'execute_query', lambda sql, params=None, fetch=None: None)
    monkeypatch.setattr(payments, 'checkout', lambda actor, oid, **kw: payments.response(order_row))

    course_row = {
        'id': CID,
        'title': 'Applied AI Systems',
        'marked_price_paise': 5000000,
        'discount_bps': 1000,
        'status': 'published',
        'archived': False,
    }
    # Raw PostgreSQL row (only existing payment_orders columns: marked = total + discount)
    order_row = {
        'id': OID,
        'request_id': RID,
        'user_id': UID,
        'course_id': CID,
        'course_title': 'Applied AI Systems',
        'buyer_name': 'QA Student',
        'buyer_email': 'student@example.invalid',
        'marked_price_paise': 5810000,
        'discount_bps': 1000,
        'discount_paise': 500000,
        'total_paise': 5310000,
        'status': 'pending',
        'mode': 'live',
        'provider_order_id': None,
        'provider_payment_id': None,
        'fee_account_id': None,
        'fee_installment_id': None,
        'created_at': AFTER_GST,
        'expires_at': AFTER_GST + datetime.timedelta(days=7),
    }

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

    # Pending lookup must scope by created_at >= GST cutoff so old untaxed pending orders are not reused
    pending_sql, pending_params = cur.queries[3]
    assert 'created_at>=' in pending_sql
    assert billing.gst_effective_at() in pending_params

    # Insert must use ONLY existing payment_orders columns and satisfy total = marked - discount
    insert_sql, insert_params = cur.queries[6]
    assert 'tax_bps' not in insert_sql and 'tax_paise' not in insert_sql
    stored_marked, stored_bps, stored_discount, stored_total = insert_params[7:11]
    assert (stored_marked, stored_bps, stored_discount, stored_total) == (5810000, 1000, 500000, 5310000)
    assert stored_total == stored_marked - stored_discount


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
        'marked_price_paise': 2949882,
        'discount_bps': 0,
        'discount_paise': 0,
        'total_paise': 2949882,
        'status': 'pending',
        'mode': 'live',
        'provider_order_id': None,
        'provider_payment_id': None,
        'fee_account_id': None,
        'fee_installment_id': None,
        'created_at': AFTER_GST,
        'expires_at': AFTER_GST + datetime.timedelta(days=7),
    }
    cur = _patch_cursor(
        monkeypatch,
        [
            {'id': UID, 'name': 'QA Student', 'email': 'student@example.invalid'},
            None,
            None,
            None,
            course_row,
            {'?column?': 1},
            None,
            order_row,
        ],
    )
    out = payments.create(ACTOR, {'course_id': CID, 'request_id': RID, 'product_type': 'programme_plus'})
    assert out['marked_price_paise'] == 2499900
    assert out['subtotal_paise'] == 2499900
    assert out['tax_paise'] == 449982
    assert out['total_paise'] == 2949882
    _, insert_params = cur.queries[7]
    assert insert_params[7:11] == (2949882, 0, 0, 2949882)


def test_historical_and_installment_orders_remain_untaxed():
    historical = {
        'id': OID,
        'course_title': 'Data & AI Platform Engineer',
        'marked_price_paise': 4999900,
        'discount_bps': 0,
        'discount_paise': 0,
        'total_paise': 4999900,
        'mode': 'live',
        'fee_installment_id': None,
        'created_at': BEFORE_GST,
    }
    out_hist = payments.response(historical)
    assert out_hist['marked_price_paise'] == 4999900
    assert out_hist['tax_paise'] == 0
    assert out_hist['total_paise'] == 4999900

    installment = {
        'id': OID,
        'course_title': 'Data & AI Platform Engineer',
        'marked_price_paise': 2949882,
        'discount_bps': 0,
        'discount_paise': 0,
        'total_paise': 2949882,
        'mode': 'live',
        'fee_installment_id': str(uuid.uuid4()),
        'created_at': AFTER_GST,
    }
    out_inst = payments.response(installment)
    assert out_inst['tax_paise'] == 0
    assert out_inst['total_paise'] == 2949882


def test_checkout_sends_tax_inclusive_amount_to_razorpay_and_payintelli(monkeypatch):
    order_row = {
        'id': OID,
        'request_id': RID,
        'user_id': UID,
        'course_id': CID,
        'course_title': 'Applied AI Systems',
        'buyer_name': 'QA Student',
        'buyer_email': 'student@example.invalid',
        'marked_price_paise': 5810000,
        'discount_bps': 1000,
        'discount_paise': 500000,
        'total_paise': 5310000,
        'status': 'pending',
        'mode': 'live',
        'provider_order_id': None,
        'provider_payment_id': None,
        'fee_account_id': None,
        'fee_installment_id': None,
        'created_at': AFTER_GST,
        'expires_at': AFTER_GST + datetime.timedelta(days=7),
        'server_now': AFTER_GST,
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
    assert rzp_checkout['tax_paise'] == 810000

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
    assert pi_checkout['tax_paise'] == 810000
