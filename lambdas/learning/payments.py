"""Razorpay and PayIntelli orders, captured-payment fulfillment and authenticated webhook ingestion.

Amounts come from persisted quotes, never the browser. Test mode is restricted to
explicit QA recipients. Historical demo orders remain in the demo ledger.
"""
import base64
import datetime
import hashlib
import hmac
import json
import logging
import os
import re
import time
import uuid
from decimal import Decimal
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from shared.db import execute_query, get_db_cursor
from learning.validation import ApiError, identifier, integer
from learning.service import admin

_cache = None
_pi_cache = None
_client = None
_s3_client = None
_gateway_cache = None
_GATEWAY_CACHE_TTL_SECONDS = 3.0
_GATEWAY_CONFIG_KEY = '_config/payment-gateway.json'
logger = logging.getLogger(__name__)


def razorpay_enabled():
    return os.environ.get('RAZORPAY_ENABLED', 'false').lower() == 'true'


def payintelli_enabled():
    return os.environ.get('PAYINTELLI_ENABLED', 'false').lower() == 'true'


def configured_providers():
    providers = []
    if razorpay_enabled():
        providers.append('razorpay')
    if payintelli_enabled():
        providers.append('payintelli')
    return providers


def _gateway_s3():
    global _s3_client
    if _s3_client is None:
        _s3_client = boto3.client(
            's3',
            config=Config(connect_timeout=3, read_timeout=5, retries={'mode': 'standard', 'total_max_attempts': 2}),
        )
    return _s3_client


def _gateway_bucket():
    return (os.environ.get('PAYMENT_GATEWAY_BUCKET') or os.environ.get('CERTIFICATE_BUCKET') or '').strip()


def _read_gateway_record():
    global _gateway_cache
    now_mono = time.monotonic()
    if _gateway_cache and now_mono < _gateway_cache[1]:
        return _gateway_cache[0]
    bucket = _gateway_bucket()
    if not bucket:
        return None
    record = None
    try:
        obj = _gateway_s3().get_object(Bucket=bucket, Key=_GATEWAY_CONFIG_KEY)
        parsed = json.loads(obj['Body'].read().decode('utf-8'))
        if isinstance(parsed, dict) and parsed.get('active_provider') in ('razorpay', 'payintelli'):
            record = parsed
    except ClientError as exc:
        code = str((exc.response or {}).get('Error', {}).get('Code', ''))
        if code not in ('NoSuchKey', '404', 'NotFound'):
            logger.warning('Could not read payment gateway config from S3: %s', code)
    except Exception as exc:
        logger.warning('Could not read payment gateway config: %s', type(exc).__name__)
    _gateway_cache = (record, now_mono + _GATEWAY_CACHE_TTL_SECONDS)
    return record


def saved_active_provider():
    record = _read_gateway_record()
    return record.get('active_provider') if isinstance(record, dict) else None


def active_provider():
    configured = configured_providers()
    if not configured:
        return None
    saved = saved_active_provider()
    if saved in configured:
        return saved
    if 'payintelli' in configured:
        return 'payintelli'
    return configured[0]


def available_providers():
    current = active_provider()
    return [current] if current else []


def enabled():
    return bool(available_providers())


def resolve_provider(requested=None):
    configured = configured_providers()
    avail = available_providers()
    if not avail and enabled():
        avail = ['razorpay']
    if requested is not None:
        if not isinstance(requested, str) or requested not in ('razorpay', 'payintelli'):
            raise ApiError(400, 'Invalid payment provider')
        if requested == 'razorpay' and not (razorpay_enabled() or configured or avail):
            raise ApiError(503, 'Razorpay checkout is not available')
        if requested == 'payintelli' and not (payintelli_enabled() or 'payintelli' in avail):
            raise ApiError(503, 'PayIntelli checkout is not available')
        return requested
    if avail:
        return avail[0]
    raise ApiError(503, 'Online checkout is not available yet')


def _secret_client():
    global _client
    if _client is None:
        _client = boto3.client('secretsmanager', config=Config(connect_timeout=3, read_timeout=5,
            retries={'mode': 'standard', 'total_max_attempts': 2}))
    return _client


def _razorpay_credentials():
    global _cache
    arn = os.environ.get('RAZORPAY_SECRET_ARN')
    if not arn or not razorpay_enabled():
        raise ApiError(503, 'Online checkout is not available yet')
    if _cache and _cache[0] == arn and time.monotonic() < _cache[2]:
        return _cache[1]
    value = json.loads(_secret_client().get_secret_value(SecretId=arn)['SecretString'])
    mode = value.get('mode')
    if mode not in ('test', 'live') or not value.get('key_id', '').startswith('rzp_'+mode+'_') or not value.get('key_secret'):
        raise ApiError(503, 'Payment configuration is unavailable')
    _cache = (arn, value, time.monotonic()+60)
    return value


def payintelli_credentials():
    """Loads PayIntelli API credentials strictly from server Secrets Manager or Lambda env vars."""
    global _pi_cache
    if not payintelli_enabled():
        raise ApiError(503, 'PayIntelli checkout is not available')
    arn = os.environ.get('PAYINTELLI_SECRET_ARN')
    cache_key = arn or 'env'
    if _pi_cache and _pi_cache[0] == cache_key and time.monotonic() < _pi_cache[2]:
        return _pi_cache[1]
    if arn:
        value = json.loads(_secret_client().get_secret_value(SecretId=arn)['SecretString'])
    else:
        raw_emails = os.environ.get('PAYINTELLI_TEST_BUYER_EMAILS', '')
        value = {
            'mode': os.environ.get('PAYINTELLI_MODE', 'test'),
            'api_base_url': os.environ.get('PAYINTELLI_BASE_URL', 'https://checkout-api-dev.payintelli.com'),
            'payment_api_base_url': os.environ.get('PAYINTELLI_PAYMENT_BASE_URL', ''),
            'api_key': os.environ.get('PAYINTELLI_API_KEY', ''),
            'payment_api_key': os.environ.get('PAYINTELLI_PAYMENT_API_KEY', '') or os.environ.get('PAYINTELLI_REFUND_API_KEY', ''),
            'client_id': os.environ.get('PAYINTELLI_CLIENT_ID', ''),
            'webhook_secret': os.environ.get('PAYINTELLI_WEBHOOK_SECRET', ''),
            'webhook_api_key': os.environ.get('PAYINTELLI_WEBHOOK_API_KEY', ''),
            'webhook_api_keys': os.environ.get('PAYINTELLI_WEBHOOK_API_KEYS', ''),
            'environment': os.environ.get('PAYINTELLI_ENVIRONMENT', 'development'),
            'test_buyer_emails': [e.strip() for e in raw_emails.split(',') if e.strip()],
        }
    mode = value.get('mode', 'test')
    base_url = str(value.get('api_base_url') or os.environ.get('PAYINTELLI_BASE_URL', 'https://checkout-api-dev.payintelli.com')).rstrip('/')
    raw_payment_url = str(value.get('payment_api_base_url') or os.environ.get('PAYINTELLI_PAYMENT_BASE_URL', '')).strip().rstrip('/')
    payment_base_url = raw_payment_url or (base_url.replace('checkout-api', 'payment-api', 1) if 'checkout-api' in base_url else base_url)
    api_key = str(value.get('api_key') or '').strip()
    payment_api_key = str(value.get('refund_api_key') or value.get('payment_api_key') or os.environ.get('PAYINTELLI_REFUND_API_KEY', '') or os.environ.get('PAYINTELLI_PAYMENT_API_KEY', '') or api_key).strip()
    raw_wh_keys = []
    for candidate in (value.get('webhook_api_key'), value.get('webhook_api_keys')):
        if isinstance(candidate, list):
            raw_wh_keys.extend(str(k).strip() for k in candidate if str(k).strip())
        elif isinstance(candidate, str) and candidate.strip():
            raw_wh_keys.extend(k.strip() for k in candidate.split(',') if k.strip())
    webhook_api_keys = list(dict.fromkeys(raw_wh_keys))
    client_id = str(value.get('client_id') or '').strip()
    if mode not in ('test', 'live') or not api_key or not client_id.isdigit() or not base_url.startswith(('https://', 'http://localhost', 'http://127.0.0.1')) or not payment_base_url.startswith(('https://', 'http://localhost', 'http://127.0.0.1')):
        raise ApiError(503, 'PayIntelli payment configuration is unavailable')
    normalized = {
        **value,
        'mode': mode,
        'api_base_url': base_url,
        'payment_api_base_url': payment_base_url,
        'api_key': api_key,
        'payment_api_key': payment_api_key,
        'client_id': client_id,
        'webhook_secret': str(value.get('webhook_secret') or ''),
        'webhook_api_key': webhook_api_keys[0] if webhook_api_keys else '',
        'webhook_api_keys': webhook_api_keys,
        'environment': str(value.get('environment') or ('production' if mode == 'live' else 'development')),
        'test_buyer_emails': value.get('test_buyer_emails') or [],
    }
    _pi_cache = (cache_key, normalized, time.monotonic()+60)
    return normalized


def credentials():
    if razorpay_enabled():
        return _razorpay_credentials()
    if payintelli_enabled():
        return payintelli_credentials()
    raise ApiError(503, 'Online checkout is not available yet')


def active_credentials():
    if active_provider() == 'payintelli':
        return payintelli_credentials()
    return credentials()


def _provider_status(provider_id):
    is_enabled = payintelli_enabled() if provider_id == 'payintelli' else razorpay_enabled()
    label = 'NTT (PayIntelli)' if provider_id == 'payintelli' else 'Razorpay'
    mode = None
    configured = False
    error = None
    if is_enabled:
        try:
            cfg = payintelli_credentials() if provider_id == 'payintelli' else _razorpay_credentials()
            mode = cfg.get('mode')
            configured = mode in ('test', 'live')
        except ApiError as exc:
            error = str(exc)
    return {
        'id': provider_id,
        'label': label,
        'enabled': is_enabled,
        'configured': configured,
        'mode': mode,
        **({'error': error} if error else {}),
    }


def public_gateway():
    return {
        'active_provider': active_provider(),
        'available_providers': available_providers(),
    }


def admin_gateway(actor):
    admin(actor)
    record = _read_gateway_record()
    return {
        'active_provider': active_provider(),
        'configured_providers': configured_providers(),
        'providers': [_provider_status('payintelli'), _provider_status('razorpay')],
        'updated_at': record.get('updated_at') if isinstance(record, dict) else None,
    }


def set_active_provider(actor, body):
    global _gateway_cache
    admin(actor)
    if not isinstance(body, dict) or set(body) != {'provider'}:
        raise ApiError(400, 'Provide provider ("payintelli" or "razorpay")')
    choice = body.get('provider')
    if choice not in ('razorpay', 'payintelli'):
        raise ApiError(400, 'Provider must be "payintelli" or "razorpay"')
    status = _provider_status(choice)
    if not status['enabled'] or not status['configured']:
        raise ApiError(409, f"{status['label']} is not configured on the server")
    bucket = _gateway_bucket()
    if not bucket:
        raise ApiError(503, 'Gateway configuration storage is unavailable')
    record = {
        'active_provider': choice,
        'updated_by': actor['id'],
        'updated_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }
    _gateway_s3().put_object(
        Bucket=bucket,
        Key=_GATEWAY_CONFIG_KEY,
        Body=json.dumps(record).encode('utf-8'),
        ContentType='application/json',
        ServerSideEncryption='AES256',
    )
    _gateway_cache = (record, time.monotonic() + _GATEWAY_CACHE_TTL_SECONDS)
    return admin_gateway(actor)


def provider(method, path, data=None):
    config = credentials()
    auth = base64.b64encode((config['key_id']+':'+config['key_secret']).encode()).decode()
    req = Request('https://api.razorpay.com/v1/'+path, method=method,
        data=json.dumps(data).encode() if data is not None else None,
        headers={'Authorization':'Basic '+auth, 'Content-Type':'application/json'})
    try:
        with urlopen(req, timeout=8) as response:
            return json.load(response)
    except HTTPError as exc:
        if method == 'POST' and path.endswith('/refund') and exc.code in (400, 404, 409, 422):
            try:
                err_body = json.loads(exc.read().decode('utf-8'))
                desc = str(((err_body or {}).get('error') or {}).get('description') or '').strip()
                if desc:
                    raise ApiError(409, desc[:240]) from None
            except (ValueError, UnicodeDecodeError, AttributeError):
                pass
        # Never log provider bodies, credentials or buyer details.
        raise ApiError(502, 'Payment provider is temporarily unavailable; check your order before retrying') from None
    except (URLError, TimeoutError, ValueError):
        # Never log provider bodies, credentials or buyer details.
        raise ApiError(502, 'Payment provider is temporarily unavailable; check your order before retrying') from None


def _payintelli_payment_base_url(config):
    explicit = str((config or {}).get('payment_api_base_url') or '').strip().rstrip('/')
    if explicit:
        return explicit
    checkout_base = str((config or {}).get('api_base_url') or 'https://checkout-api-dev.payintelli.com').strip().rstrip('/')
    return checkout_base.replace('checkout-api', 'payment-api', 1) if 'checkout-api' in checkout_base else checkout_base


def _payintelli_payment_api_key(config):
    return str((config or {}).get('payment_api_key') or (config or {}).get('api_key') or '').strip()


def payintelli_request(method, path, data=None, config=None, headers=None, base_url=None, api_key=None, surface_client_errors=False):
    """Server-to-server HTTP helper for PayIntelli API using pi-api-key and pi-client-id headers."""
    cfg = config or payintelli_credentials()
    root_url = str(base_url or cfg['api_base_url']).rstrip('/')
    url = root_url + '/' + path.lstrip('/')
    req_headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'pi-api-key': str(api_key or cfg['api_key']),
        'pi-client-id': str(cfg['client_id']),
    }
    if headers:
        req_headers.update(headers)
    req = Request(
        url,
        method=method,
        data=json.dumps(data).encode() if data is not None else None,
        headers=req_headers,
    )
    max_attempts = 2 if (method == 'GET' or path == '/en/api/v1/checkout/create') else 1
    for attempt in range(max_attempts):
        try:
            with urlopen(req, timeout=10) as resp:
                parsed = json.load(resp)
                if isinstance(parsed, dict) and isinstance(parsed.get('data'), dict):
                    return parsed['data']
                return parsed
        except HTTPError as exc:
            if attempt + 1 < max_attempts and exc.code in (502, 503, 504):
                logger.warning('PayIntelli %s %s returned HTTP %s; retrying once', method, path, exc.code)
                time.sleep(0.4)
                continue
            if surface_client_errors:
                if exc.code in (401, 403):
                    raise ApiError(502, 'PayIntelli payment API credentials do not allow refunds; check payment API key configuration') from None
                if exc.code in (400, 404, 409, 422):
                    try:
                        err_body = json.loads(exc.read().decode('utf-8'))
                        msg = str((err_body or {}).get('message') or (err_body or {}).get('detail') or '').strip()
                        if msg:
                            raise ApiError(409, msg[:240]) from None
                    except (ValueError, UnicodeDecodeError, AttributeError):
                        pass
            # Never log provider bodies, credentials or buyer details.
            logger.warning('PayIntelli %s %s returned HTTP %s', method, path, exc.code)
            raise ApiError(502, 'Payment provider is temporarily unavailable; check your order before retrying') from None
        except (URLError, TimeoutError, ValueError) as exc:
            if attempt + 1 < max_attempts and isinstance(exc, (URLError, TimeoutError)):
                logger.warning('PayIntelli %s %s failed (%s); retrying once', method, path, type(exc).__name__)
                time.sleep(0.4)
                continue
            logger.warning('PayIntelli %s %s failed: %s', method, path, type(exc).__name__)
            raise ApiError(502, 'Payment provider is temporarily unavailable; check your order before retrying') from None


PROGRAMME_PLUS_PREFIX = 'Programme+ · '


def is_programme_order(row):
    return str(row.get('course_title', '')).startswith(PROGRAMME_PLUS_PREFIX)


def _order_provider(row):
    order_ref = str((row or {}).get('provider_order_id') or '').strip()
    pay_ref = str((row or {}).get('provider_payment_id') or '').strip()
    if order_ref.startswith('order_') or pay_ref.startswith('pay_'):
        return 'razorpay'
    if order_ref or pay_ref:
        return 'payintelli'
    return None


def _student_checkout_base():
    base = os.environ.get('STUDENT_CHECKOUT_URL', '').strip().rstrip('/')
    return base or 'https://learn.ai4impact.in/checkout'


def response(row, provider_name=None):
    from learning.billing import order_gst_breakdown
    gst = order_gst_breakdown(row)
    is_programme = is_programme_order(row)
    existing = _order_provider(row)
    if provider_name in ('razorpay', 'payintelli'):
        resolved = provider_name
        providers_for_order = [provider_name]
    elif existing:
        resolved = existing
        providers_for_order = [existing]
    else:
        avail = available_providers() or (['razorpay'] if enabled() else [])
        resolved = avail[0] if avail else 'razorpay'
        providers_for_order = avail
    return {
        **row,
        'demo': False,
        'product_type': 'programme_plus' if is_programme else 'course',
        'marked_price_paise': gst['marked_price_paise'],
        'subtotal_paise': gst['subtotal_paise'],
        'tax_bps': gst['tax_bps'],
        'tax_percentage': gst['tax_percentage'],
        'tax_paise': gst['tax_paise'],
        'provider': resolved,
        'payment_provider': 'PayIntelli' if resolved == 'payintelli' else 'Razorpay',
        'available_providers': providers_for_order,
        'checkout_url': _student_checkout_base() + '/' + str(row['id']),
        'invoice_url': '/billing/orders/' + str(row['id']) + '/invoice',
        'notice': 'Test payment. No real money is collected.' if row['mode'] == 'test' else (
            'Programme+ access is granted after payment capture is verified.' if is_programme
            else 'Course access is granted after payment capture is verified.'
        ),
    }


def allowed_test_buyer(email, config):
    return email.lower() in [str(x).lower() for x in config.get('test_buyer_emails', [])]


def programme_plus_price_paise():
    raw = os.environ.get('PROGRAMME_PLUS_PRICE_PAISE', '2499900')
    try:
        value = int(raw)
    except ValueError:
        value = 2499900
    return value if value >= 100 else 2499900


def create(actor, body, as_admin=False):
    from learning.billing import GST_TAX_BPS, amounts, gst_effective_at
    if as_admin: admin(actor)
    if set(body) - ({'course_id', 'request_id', 'buyer_email', 'product_type', 'provider'} if as_admin else {'course_id', 'request_id', 'product_type', 'provider'}):
        raise ApiError(400, 'Unknown order field')
    product_type = body.get('product_type') or 'course'
    if product_type not in ('course', 'programme_plus'):
        raise ApiError(400, 'Invalid product_type')
    selected_provider = resolve_provider(body.get('provider'))
    cid, rid = identifier(body.get('course_id')), identifier(body.get('request_id'))
    config = payintelli_credentials() if selected_provider == 'payintelli' else credentials()
    # Agreed installments override public catalog pricing in the student Buy flow.
    lookup = body.get('buyer_email') if as_admin else actor['id']
    if product_type == 'course' and isinstance(lookup, str):
        clause = 'lower(u.email)=%s' if as_admin else 'a.user_id=%s'
        plan = execute_query('SELECT a.id FROM fee_accounts a JOIN users u ON u.id=a.user_id WHERE a.course_id=%s AND a.mode=%s AND a.source_order_id IS NULL AND a.closed_at IS NULL AND ' + clause, (cid, config['mode'], lookup.strip().lower() if as_admin else lookup), fetch='one')
        if plan:
            from learning.fee_ledger import pay_link
            return pay_link(actor, str(plan['id']), {'request_id': rid})
    with get_db_cursor() as cur:
        if as_admin:
            email = body.get('buyer_email')
            if not isinstance(email, str) or not email.strip() or len(email) > 254: raise ApiError(400, 'buyer_email is required')
            cur.execute('SELECT id,name,email FROM users WHERE lower(email)=%s', (email.strip().lower(),))
        else:
            cur.execute('SELECT id,name,email FROM users WHERE id=%s', (actor['id'],))
        buyer = cur.fetchone()
        if not buyer: raise ApiError(404, 'Student account not found')
        if config['mode'] == 'test' and not allowed_test_buyer(buyer['email'], config):
            raise ApiError(403, 'Checkout is currently available to authorized test accounts only')
        cur.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,0))', ('payment:' + str(buyer['id']) + cid + ':' + product_type,))
        cur.execute('SELECT * FROM payment_orders WHERE user_id=%s AND request_id=%s', (buyer['id'], rid))
        row = cur.fetchone()
        if row and (str(row['course_id']) != cid or ('programme_plus' if is_programme_order(row) else 'course') != product_type):
            raise ApiError(409, 'Request ID was used for another order')
        if not row:
            title_filter = "AND course_title LIKE 'Programme+ · %%'" if product_type == 'programme_plus' else "AND course_title NOT LIKE 'Programme+ · %%'"
            provider_filter = (
                "AND (provider_order_id IS NULL OR LEFT(provider_order_id, 6)='order_')"
                if selected_provider == 'razorpay'
                else "AND (provider_order_id IS NULL OR LEFT(provider_order_id, 6)<>'order_')"
            )
            cur.execute("SELECT * FROM payment_orders WHERE user_id=%s AND course_id=%s AND mode=%s AND created_at>=%s AND status='pending' AND expires_at>now() " + title_filter + " " + provider_filter + " ORDER BY created_at DESC LIMIT 1", (buyer['id'], cid, config['mode'], gst_effective_at()))
            row = cur.fetchone()
        if not row:
            cur.execute("SELECT * FROM courses WHERE id=%s AND archived=false AND status='published' FOR SHARE", (cid,))
            course = cur.fetchone()
            if not course: raise ApiError(404, 'Published course not found')
            cur.execute("SELECT 1 FROM course_registrations WHERE user_id=%s AND course_id=%s AND status IN ('registered','completed')", (buyer['id'], cid))
            has_course_reg = bool(cur.fetchone())
            if product_type == 'programme_plus':
                if not has_course_reg: raise ApiError(409, 'Active course enrollment is required before registering for Programme+')
                cur.execute("SELECT 1 FROM payment_orders WHERE user_id=%s AND course_id=%s AND course_title LIKE 'Programme+ · %%' AND mode=%s AND status IN ('paid','partially_refunded')", (buyer['id'], cid, config['mode']))
                if cur.fetchone(): raise ApiError(409, 'You already have Programme+ access for this course')
                price = amounts(programme_plus_price_paise(), 0, GST_TAX_BPS)
                order_title = PROGRAMME_PLUS_PREFIX + course['title']
            else:
                if has_course_reg: raise ApiError(409, 'You already have access to this course')
                price = amounts(int(course['marked_price_paise']), course['discount_bps'], GST_TAX_BPS)
                if price['total_paise'] < 100: raise ApiError(400, 'This course does not require online payment')
                order_title = course['title']
            # Persist tax-inclusive total_paise in existing payment_orders schema without altering DB constraints.
            stored_marked = price['total_paise'] + price['discount_paise']
            cur.execute('''INSERT INTO payment_orders(id,request_id,user_id,course_id,course_title,buyer_name,buyer_email,
                marked_price_paise,discount_bps,discount_paise,total_paise,mode,created_by)
                VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *''',
                (str(uuid.uuid4()), rid, buyer['id'], cid, order_title, buyer['name'] or 'Learner', buyer['email'],
                 stored_marked, price['discount_bps'], price['discount_paise'], price['total_paise'], config['mode'], actor['id']))
            row = cur.fetchone()
    # Persist receipt before the external call. Defer PayIntelli session creation until checkout()
    # so the student checkout page can validate billing details before calling PayIntelli.
    if body.get('provider') is not None:
        return checkout(actor, str(row['id']), as_admin=as_admin, provider_name=selected_provider)
    if selected_provider == 'payintelli' and not row.get('provider_order_id'):
        return response(row, 'payintelli')
    if len(available_providers()) > 1 and not row.get('provider_order_id'):
        return response(row)
    return checkout(actor, str(row['id']), as_admin=as_admin)


def get(actor, oid):
    row = execute_query('SELECT * FROM payment_orders WHERE id=%s', (identifier(oid),), fetch='one')
    if row and (actor['admin'] or str(row['user_id']) == actor['id']): return response(row)
    raise ApiError(404, 'Order not found')


def _payintelli_urls(order_id, config):
    checkout_base = _student_checkout_base()
    success_url = f'{checkout_base}/{order_id}?payment_provider=payintelli'
    cancel_url = f'{success_url}&payment_status=cancelled'
    webhook_url = (config.get('webhook_url') or os.environ.get('PAYINTELLI_WEBHOOK_URL') or '').strip()
    if not webhook_url:
        api_base = (os.environ.get('AI4IMPACT_API_URL') or os.environ.get('API_BASE_URL') or '').strip().rstrip('/')
        if api_base:
            webhook_url = f'{api_base}/webhooks/payintelli'
    if not webhook_url:
        raise ApiError(503, 'PayIntelli webhook URL is not configured')
    return success_url, cancel_url, webhook_url


def _payintelli_product_line(row, course_slug=None, installment_number=None):
    total_paise = int(row['total_paise'])
    slug_or_id = (course_slug or str(row['course_id']))[:24]
    if row.get('fee_account_id'):
        suffix = f' (Installment #{installment_number})' if installment_number else ' (Fee Installment)'
        return {
            'merchantProductId': f"fee-account:{row['fee_account_id']}",
            'productName': (str(row['course_title']) + suffix)[:200],
            'sku': f'FEE-{slug_or_id}',
            'quantity': 1,
            'unitPrice': total_paise,
            'totalAmount': total_paise,
            'nttProductCode': 'AIPAY',
        }
    if is_programme_order(row):
        return {
            'merchantProductId': f"programme-plus:{row['course_id']}",
            'productName': str(row['course_title'])[:200],
            'sku': f'PROGPLUS-{slug_or_id}',
            'quantity': 1,
            'unitPrice': total_paise,
            'totalAmount': total_paise,
            'nttProductCode': 'AIPAY',
        }
    return {
        'merchantProductId': str(row['course_id']),
        'productName': str(row['course_title'])[:200],
        'sku': f'COURSE-{slug_or_id}',
        'quantity': 1,
        'unitPrice': total_paise,
        'totalAmount': total_paise,
        'nttProductCode': 'AIPAY',
    }


def _normalize_payintelli_phone(raw_phone, fallback='9999999999'):
    cleaned = re.sub(r'[\s\-()]+', '', str(raw_phone or '').strip())
    if cleaned.startswith('+0'):
        cleaned = '+' + cleaned[2:].lstrip('0')
    elif not cleaned.startswith('+'):
        cleaned = cleaned.lstrip('0')
    if re.fullmatch(r'\+?[1-9]\d{5,14}', cleaned):
        return cleaned
    return fallback


def _normalize_payintelli_postal_code(raw_postal_code, fallback='560001'):
    cleaned = re.sub(r'\s+', ' ', str(raw_postal_code or '').strip())[:10]
    if re.fullmatch(r'[A-Za-z0-9\s-]{3,10}', cleaned):
        return cleaned
    return fallback


def _build_payintelli_create_payload(row, buyer_user, config, course_slug=None, installment_number=None):
    parts = [p for p in str((buyer_user or {}).get('name') or row.get('buyer_name') or '').strip().split() if p]
    first_name = (parts[0] if parts else 'Learner')[:50]
    last_name = (' '.join(parts[1:]) if len(parts) > 1 else 'Learner')[:50]
    success_url, cancel_url, webhook_url = _payintelli_urls(str(row['id']), config)
    total_paise = int(row['total_paise'])
    amount_major = float(Decimal(total_paise) / Decimal(100))
    buyer = buyer_user or {}
    user_details = {
        'firstName': first_name,
        'lastName': last_name,
        'email': row['buyer_email'],
        'clientUserId': str(row['user_id'])[:100],
        'phone': _normalize_payintelli_phone(buyer.get('phone'), fallback=str(config.get('default_phone') or '9999999999')),
        'address': (str(buyer.get('address') or '').strip() or str(config.get('default_address') or 'Online Learner'))[:200],
        'city': (str(buyer.get('city') or '').strip() or str(config.get('default_city') or 'Bengaluru'))[:50],
        'state': (str(buyer.get('state') or '').strip() or str(config.get('default_state') or 'Karnataka'))[:50],
        'country': 'IN',
        'postalCode': _normalize_payintelli_postal_code(buyer.get('postal_code'), fallback=str(config.get('default_postal_code') or '560001')),
    }
    notification = {'webhookUrl': webhook_url}
    if success_url:
        notification['successUrl'] = success_url
    if cancel_url:
        notification['cancelUrl'] = cancel_url
    return {
        'clientOrderDetails': {'clientOrderId': str(row['id'])},
        'userDetails': user_details,
        'transaction': {'amount': amount_major, 'currency': 'INR'},
        'notification': notification,
        'products': [_payintelli_product_line(row, course_slug=course_slug, installment_number=installment_number)],
    }


def _payintelli_checkout(row, config):
    existing_ref = str(row.get('provider_order_id') or '')
    if existing_ref and not existing_ref.startswith('order_'):
        try:
            settled = _reconcile_payintelli_order(row, existing_ref, config)
            if settled and settled.get('status') != 'pending':
                return settled
        except ApiError as exc:
            if exc.status < 500:
                raise
            logger.warning('PayIntelli status pre-check failed for order %s (HTTP %s); creating fresh session', row.get('id'), exc.status)
    with get_db_cursor() as cur:
        cur.execute('SELECT *,now() AS server_now FROM payment_orders WHERE id=%s FOR UPDATE', (row['id'],))
        locked = cur.fetchone()
        # Another checkout can claim the order between checkout() and this lock.
        locked_provider = _order_provider(locked)
        if locked_provider == 'razorpay':
            raise ApiError(409, 'Order was already initiated with razorpay; create a new order to use payintelli')
        if locked['mode'] != config['mode']:
            raise ApiError(409, 'Order belongs to a different payment mode')
        if locked['status'] != 'pending':
            return response(locked, 'payintelli')
        if locked['expires_at'] <= locked['server_now']:
            raise ApiError(410, 'Payment link expired; create a new order')
        cur.execute('SELECT name,email,phone,address,postal_code,city,state FROM users WHERE id=%s', (locked['user_id'],))
        buyer_user = cur.fetchone()
        cur.execute('SELECT slug FROM courses WHERE id=%s', (locked['course_id'],))
        course_row = cur.fetchone()
        installment_number = None
        if locked.get('fee_installment_id'):
            cur.execute('SELECT number FROM fee_installments WHERE id=%s', (locked['fee_installment_id'],))
            inst_row = cur.fetchone()
            installment_number = inst_row.get('number') if inst_row else None
        req_payload = _build_payintelli_create_payload(
            locked,
            buyer_user,
            config,
            course_slug=(course_row or {}).get('slug'),
            installment_number=installment_number,
        )
        session = payintelli_request('POST', '/en/api/v1/checkout/create', req_payload, config=config)
        checkout_id = str(session.get('checkoutId') or '').strip()
        if not checkout_id:
            raise ApiError(502, 'PayIntelli did not return a checkout session ID')
        cur.execute('UPDATE payment_orders SET provider_order_id=%s,updated_at=now() WHERE id=%s RETURNING *', (checkout_id, locked['id']))
        updated = cur.fetchone()
    if session.get('nttData'):
        sdk_payload = {'gateway': 'atom', 'nttData': session['nttData']}
    elif session.get('checkoutUrl') or session.get('sdkCheckoutUrl'):
        sdk_payload = {'checkout_url': session.get('sdkCheckoutUrl') or session.get('checkoutUrl')}
    else:
        raise ApiError(502, 'PayIntelli session did not include modal or redirect parameters')
    return {
        **response(updated, 'payintelli'),
        'provider': 'payintelli',
        'payintelli': {
            'clientId': str(config['client_id']),
            'environment': config['environment'],
            'checkoutId': checkout_id,
            'transactionId': str(session.get('transactionId') or ''),
            'payload': sdk_payload,
        },
    }


def checkout(actor, oid, as_admin=False, provider_name=None):
    row = get(actor, oid)
    if str(row['user_id']) != actor['id'] and not as_admin: raise ApiError(403, 'Only the buyer can pay this order')
    existing_provider = _order_provider(row)
    if existing_provider and provider_name is not None and existing_provider != provider_name:
        raise ApiError(409, f'Order was already initiated with {existing_provider}; create a new order to use {provider_name}')
    selected_provider = resolve_provider(provider_name or existing_provider)
    config = payintelli_credentials() if selected_provider == 'payintelli' else credentials()
    if config['mode'] == 'test' and not allowed_test_buyer(row['buyer_email'], config): raise ApiError(403, 'This account is not authorized for test checkout')
    if row['mode'] != config['mode'] and (existing_provider or row.get('fee_account_id') or row['status'] != 'pending'):
        raise ApiError(409, 'Order belongs to a different payment mode')
    if row['status'] != 'pending': return row
    with get_db_cursor() as cur:
        cur.execute('SELECT *,now() AS server_now FROM payment_orders WHERE id=%s FOR UPDATE', (row['id'],))
        locked = cur.fetchone()
        if locked['status'] != 'pending': return response(locked, selected_provider)
        locked_provider = _order_provider(locked)
        if locked_provider and locked_provider != selected_provider:
            raise ApiError(409, f'Order was already initiated with {locked_provider}; create a new order to use {selected_provider}')
        if locked['mode'] != config['mode']:
            if locked_provider or locked.get('fee_account_id'):
                raise ApiError(409, 'Order belongs to a different payment mode')
            cur.execute('UPDATE payment_orders SET mode=%s,updated_at=now() WHERE id=%s RETURNING *, now() AS server_now', (config['mode'], locked['id']))
            locked = cur.fetchone()
        if locked.get('fee_account_id'):
            cur.execute("SELECT a.total_paise+coalesce(sum(e.amount_paise) FILTER (WHERE e.kind='fee_adjustment'),0)-coalesce(sum(e.amount_paise) FILTER (WHERE e.kind<>'fee_adjustment'),0) AS remaining FROM fee_accounts a LEFT JOIN fee_entries e ON e.account_id=a.id WHERE a.id=%s GROUP BY a.id", (locked['fee_account_id'],))
            balance = cur.fetchone()
            if balance and int(locked['total_paise']) > int(balance['remaining']): raise ApiError(409, 'This payment link exceeds the current outstanding balance')
        if locked['expires_at'] <= locked['server_now']: raise ApiError(410, 'Payment link expired; create a new order')
        if selected_provider == 'razorpay':
            if not locked['provider_order_id']:
                existing = provider('GET', 'orders?receipt=' + str(locked['id']) + '&count=100').get('items', [])
                matches = [o for o in existing if o.get('receipt') == str(locked['id'])]
                order = matches[0] if matches else provider('POST', 'orders', {'amount': int(locked['total_paise']), 'currency': 'INR',
                    'receipt': str(locked['id']), 'notes': {'local_order_id': str(locked['id']), 'product_type': 'programme_plus' if is_programme_order(locked) else 'course'}})
                if order.get('amount') != int(locked['total_paise']) or order.get('currency') != 'INR' or not re.fullmatch(r'order_[A-Za-z0-9]+', order.get('id', '')):
                    raise ApiError(502, 'Provider order does not match the checkout amount')
                cur.execute('UPDATE payment_orders SET provider_order_id=%s,updated_at=now() WHERE id=%s RETURNING *', (order['id'], locked['id']))
                locked = cur.fetchone()
            cur.execute('SELECT phone FROM users WHERE id=%s', (locked['user_id'],))
            buyer_user = cur.fetchone()
            buyer_phone = (buyer_user['phone'] or '').strip() if buyer_user and buyer_user.get('phone') else ''
            prefill = {'name': locked['buyer_name'], 'email': locked['buyer_email']}
            if buyer_phone: prefill['contact'] = buyer_phone
            return {**response(locked, 'razorpay'), 'provider': 'razorpay', 'checkout': {'key': config['key_id'], 'order_id': locked['provider_order_id'],
                'amount': int(locked['total_paise']), 'currency': 'INR', 'name': 'AI4Impact', 'description': locked['course_title'],
                'prefill': prefill, 'theme': {'color': '#008b78'}}}
    return _payintelli_checkout(locked, config)


def _finalize_order_settlement(cur, row, provider_payment_id, refunded_paise, source_prefix, provider_name):
    from learning import fee_ledger
    if row['provider_payment_id'] and row['provider_payment_id'] != provider_payment_id:
        raise ApiError(409, 'Order already has a different payment')
    if refunded_paise > row['total_paise']:
        raise ApiError(409, 'Invalid refund amount')
    status = 'refunded' if refunded_paise == row['total_paise'] else 'partially_refunded' if refunded_paise else 'paid'
    cur.execute('''UPDATE payment_orders SET status=%s,provider_payment_id=%s,refunded_paise=%s,
        completed_at=COALESCE(completed_at,now()),updated_at=now() WHERE id=%s RETURNING *''',
        (status, provider_payment_id, refunded_paise, row['id']))
    updated = cur.fetchone()
    # Never revoke pre-existing/manual access. A refund only removes the grant owned by this order.
    plan_payment = fee_ledger.linked_plan(cur, row)
    is_programme = is_programme_order(row)
    if plan_payment:
        fee_ledger.sync_access(cur, row['fee_account_id'])
    elif is_programme:
        if status == 'refunded':
            cur.execute("SELECT 1 FROM payment_orders WHERE user_id=%s AND course_id=%s AND course_title LIKE 'Programme+ · %%' AND status IN ('paid','partially_refunded') AND id<>%s", (row['user_id'], row['course_id'], row['id']))
            if not cur.fetchone():
                cur.execute("UPDATE programme_entitlements SET active=false WHERE user_id=%s AND course_id=%s", (row['user_id'], row['course_id']))
        elif row['status'] == 'pending':
            cur.execute("INSERT INTO programme_entitlements(user_id,course_id,active) VALUES(%s,%s,true) ON CONFLICT(user_id,course_id) DO UPDATE SET active=true", (row['user_id'], row['course_id']))
            cur.execute("SELECT 1 FROM course_registrations WHERE user_id=%s AND course_id=%s AND status IN ('registered','completed')", (row['user_id'], row['course_id']))
            if cur.fetchone():
                from programme.common import entitlement, credit
                uid, cid = str(row['user_id']), str(row['course_id'])
                entitlement(cur, uid, cid)
                # Preserve staff top-ups while ensuring a first paid purchase includes its quotas.
                for kind, included in [('handholding', 5), ('ai_interview', 10)]:
                    cur.execute('SELECT balance FROM programme_wallets WHERE user_id=%s AND course_id=%s AND kind=%s FOR UPDATE', (uid,cid,kind))
                    balance = cur.fetchone()['balance']
                    if balance < included:
                        credit(cur, uid, cid, kind, included-balance,
                               str(uuid.uuid5(uuid.UUID(str(row['id'])), 'purchase-quota:'+kind)),
                               'Programme+ paid purchase included credits', {'id':str(row.get('created_by') or row['user_id'])})
    else:
        source = f'{source_prefix}:' + str(row['id'])
        if status == 'refunded':
            cur.execute("UPDATE course_registrations SET status='dropped',updated_at=now() WHERE user_id=%s AND course_id=%s AND source=%s", (row['user_id'], row['course_id'], source))
        else:
            cur.execute('''INSERT INTO course_registrations(id,user_id,course_id,status,source,updated_at)
                VALUES(%s,%s,%s,'registered',%s,now()) ON CONFLICT(course_id,user_id) DO UPDATE
                SET status=CASE WHEN course_registrations.status='completed' THEN 'completed' ELSE 'registered' END,
                source=CASE WHEN course_registrations.status IN ('registered','completed') THEN course_registrations.source ELSE EXCLUDED.source END,
                updated_at=now()''', (str(uuid.uuid4()), row['user_id'], row['course_id'], source))
    if row['status'] != status:
        notification_id = str(uuid.uuid5(uuid.NAMESPACE_URL, 'ai4impact:payment:' + str(row['id']) + ':' + status))
        title = 'Payment confirmed' if status == 'paid' else 'Refund updated'
        access_ready = 'Your Programme+ career layer access is ready.' if is_programme else 'Your course access is ready.'
        message = ('Test payment confirmed. ' if row['mode'] == 'test' else 'Payment confirmed. ') + access_ready if status == 'paid' else 'Your payment refund status is ' + status.replace('_', ' ') + '.'
        if plan_payment and status == 'paid':
            message = 'Your payment was received. Your installment balance and course access have been updated.'
        cur.execute('INSERT INTO learner_notifications(id,user_id,course_id,title,body) VALUES(%s,%s,%s,%s,%s) ON CONFLICT(id) DO NOTHING', (notification_id, row['user_id'], row['course_id'], title, message))
    return response(updated, provider_name)


def apply_payment(payment):
    """Only captured funds fulfill; delayed and duplicate callbacks are monotonic."""
    if not re.fullmatch(r'pay_[A-Za-z0-9]+', str(payment.get('id', ''))): raise ApiError(400, 'Invalid payment ID')
    with get_db_cursor() as cur:
        cur.execute('SELECT * FROM payment_orders WHERE provider_order_id=%s FOR UPDATE', (payment.get('order_id'),))
        row = cur.fetchone()
        if not row: return None
        if row['mode'] != credentials()['mode']: raise ApiError(409, 'Payment mode mismatch')
        if payment.get('amount') != int(row['total_paise']) or payment.get('currency') != 'INR':
            raise ApiError(409, 'Payment amount does not match order')
        captured = payment.get('status') in ('captured', 'refunded') and payment.get('captured') is True
        from learning import fee_ledger
        fee_ledger.record_attempt(cur, row, payment)
        if not captured: return response(row, 'razorpay')
        refunded = max(int(row['refunded_paise']), int(payment.get('amount_refunded') or 0))
        return _finalize_order_settlement(cur, row, payment['id'], refunded, 'razorpay', 'razorpay')


def _lookup_payintelli_order(cur, checkout_id, client_order_id):
    if checkout_id:
        cur.execute('SELECT * FROM payment_orders WHERE provider_order_id=%s FOR UPDATE', (str(checkout_id),))
        row = cur.fetchone()
        if row:
            return row
    if client_order_id:
        try:
            oid = identifier(str(client_order_id))
            cur.execute("SELECT * FROM payment_orders WHERE id=%s AND status='pending' FOR UPDATE", (oid,))
            return cur.fetchone()
        except ApiError:
            return None
    return None


def _matches_order_amount_paise(raw_amount, expected_paise, allow_major_units=False):
    try:
        dec = Decimal(str(raw_amount))
    except Exception:
        return False
    if dec == Decimal(int(expected_paise)):
        return True
    if allow_major_units and (dec * Decimal(100)) == Decimal(int(expected_paise)):
        return True
    return False


def apply_payintelli_payment(payload):
    """Processes verified PayIntelli webhook or status poll monotonically."""
    config = payintelli_credentials()
    checkout_id = str(payload.get('checkoutId') or '').strip()
    client_order_id = str(payload.get('clientOrderId') or '').strip()
    if not checkout_id and not client_order_id:
        raise ApiError(400, 'Missing PayIntelli order identifier')
    pi_txn_id = str(payload.get('transactionId') or '').strip()
    prov_txn_id = str(payload.get('providerTransactionId') or '').strip()
    txn_ref = pi_txn_id or prov_txn_id or (f'pi_{checkout_id}' if checkout_id else '')
    if not txn_ref:
        raise ApiError(400, 'Missing PayIntelli payment reference')
    raw_status = str(payload.get('status') or '').strip().upper()
    raw_event = str(payload.get('event') or '').strip().upper()
    currency = str(payload.get('currency') or 'INR').strip().upper()
    amount = payload.get('amount')

    with get_db_cursor() as cur:
        row = _lookup_payintelli_order(cur, checkout_id, client_order_id)
        if not row:
            return None
        if row['mode'] != config['mode']:
            raise ApiError(409, 'Payment mode mismatch')
        if currency != 'INR' or (amount is not None and not _matches_order_amount_paise(amount, row['total_paise'], allow_major_units=bool(payload.get('_from_status')))):
            raise ApiError(409, 'Payment amount does not match order')
        if checkout_id and not row.get('provider_order_id'):
            cur.execute('UPDATE payment_orders SET provider_order_id=%s,updated_at=now() WHERE id=%s RETURNING *', (checkout_id, row['id']))
            row = cur.fetchone()
        from learning import fee_ledger
        fee_ledger.record_attempt(cur, row, {
            'id': txn_ref,
            'status': 'captured' if raw_status in ('SUCCESS', 'PAID', 'COMPLETED') else raw_status.lower() or 'failed',
            'error_reason': None if raw_status in ('SUCCESS', 'PAID', 'COMPLETED') else raw_status.lower(),
            'created_at': int(time.time()),
        })
        if raw_status not in ('SUCCESS', 'PAID', 'COMPLETED') and raw_event != 'PAYMENT_COMPLETED':
            return response(row, 'payintelli')
        if row['status'] in ('paid', 'partially_refunded', 'refunded'):
            return response(row, 'payintelli')
        return _finalize_order_settlement(cur, row, txn_ref, int(row['refunded_paise']), 'payintelli', 'payintelli')


def _reconcile_payintelli_order(row, checkout_id, config):
    status_resp = payintelli_request('GET', f'/en/api/v1/checkout/status/{checkout_id}', config=config)
    txn = status_resp.get('transaction') or {}
    return apply_payintelli_payment({
        'checkoutId': str(status_resp.get('checkoutId') or checkout_id),
        'clientOrderId': str(row['id']),
        'status': status_resp.get('status') or '',
        'amount': txn.get('amount'),
        'currency': txn.get('currency') or 'INR',
        '_from_status': True,
    })


def verify(actor, oid, body):
    row = get(actor, oid)
    if str(row['user_id']) != actor['id']: raise ApiError(403, 'Only the buyer can verify payment')
    if set(body) != {'razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature'}: raise ApiError(400, 'Invalid verification fields')
    if body['razorpay_order_id'] != row['provider_order_id'] or not isinstance(body['razorpay_payment_id'], str) or not re.fullmatch(r'pay_[A-Za-z0-9]+', body['razorpay_payment_id']):
        raise ApiError(400, 'Payment does not belong to this order')
    signature = hmac.new(credentials()['key_secret'].encode(), (row['provider_order_id'] + '|' + body['razorpay_payment_id']).encode(), hashlib.sha256).hexdigest()
    if not isinstance(body['razorpay_signature'], str) or not re.fullmatch(r'[a-fA-F0-9]{64}', body['razorpay_signature']) or not hmac.compare_digest(signature, body['razorpay_signature']):
        raise ApiError(400, 'Invalid payment signature')
    payment = provider('GET', 'payments/' + body['razorpay_payment_id'])
    if payment.get('order_id') != row['provider_order_id']: raise ApiError(409, 'Payment order mismatch')
    return apply_payment(payment)


def reconcile(actor, oid):
    row = get(actor, oid)
    prov_pay = str(row.get('provider_payment_id') or '')
    prov_order = str(row.get('provider_order_id') or '')
    if prov_pay.startswith('pay_'):
        apply_payment(provider('GET', 'payments/' + prov_pay))
    elif prov_order.startswith('order_') and row['status'] == 'pending':
        result = provider('GET', 'orders/' + prov_order + '/payments')
        for payment in result.get('items', []):
            if payment.get('status') in ('captured', 'refunded'): apply_payment(payment)
    elif prov_order and not prov_order.startswith('order_') and row['status'] == 'pending' and payintelli_enabled():
        _reconcile_payintelli_order(row, prov_order, payintelli_credentials())
    return get(actor, oid)


def _refund_payintelli_order(cur, row, oid, rid, reason, total_paise, current_refunded, requested_amount):
    if not payintelli_enabled():
        raise ApiError(503, 'PayIntelli refunds are not configured on the server')
    pi_config = payintelli_credentials()
    if row['mode'] != pi_config['mode']:
        raise ApiError(409, 'Payment mode mismatch')
    if current_refunded > 0:
        raise ApiError(409, 'PayIntelli orders do not support incremental refunds')
    if requested_amount is not None and requested_amount != total_paise:
        raise ApiError(409, 'NTT (PayIntelli) refunds currently support full refund amount only')

    prov_order = str(row.get('provider_order_id') or '').strip()
    prov_pay = str(row.get('provider_payment_id') or '').strip()
    refund_payload = {}
    if re.fullmatch(r'[1-9]\d{0,18}', prov_order):
        refund_payload['sessionId'] = prov_order
    elif re.fullmatch(r'[1-9]\d{0,18}', prov_pay):
        refund_payload['transactionId'] = prov_pay
    else:
        raise ApiError(409, 'Order does not have a valid PayIntelli checkout or transaction reference')
    if reason:
        refund_payload['reason'] = reason

    def _send_payintelli_refund(payload):
        return payintelli_request(
            'POST',
            '/en/api/v1/payments/refunds',
            payload,
            config=pi_config,
            headers={'pi-correlation-id': rid},
            base_url=_payintelli_payment_base_url(pi_config),
            api_key=_payintelli_payment_api_key(pi_config),
            surface_client_errors=True,
        ) or {}

    try:
        refund_resp = _send_payintelli_refund(refund_payload)
    except ApiError as exc:
        if (
            exc.status == 409
            and 'not found' in str(exc).lower()
            and 'sessionId' in refund_payload
            and re.fullmatch(r'[1-9]\d{0,18}', prov_pay)
            and prov_pay != prov_order
        ):
            alt_payload = {'transactionId': prov_pay}
            if reason:
                alt_payload['reason'] = reason
            refund_resp = _send_payintelli_refund(alt_payload)
        elif exc.status == 409 and 'not found' in str(exc).lower():
            ref = prov_order or prov_pay
            raise ApiError(
                409,
                f'PayIntelli could not find payment session {ref}. Verify PAYINTELLI_PAYMENT_BASE_URL matches the environment where this order was created.',
            ) from None
        else:
            raise
    refund_status = str(refund_resp.get('status') or '').strip().upper()
    if refund_status == 'FAILED':
        failure_code = str(refund_resp.get('failureCode') or '').strip()
        msg = f'Refund was rejected by NTT (PayIntelli) ({failure_code})' if failure_code else 'Refund was rejected by NTT (PayIntelli)'
        raise ApiError(409, msg[:240])
    if refund_status == 'PENDING':
        raise ApiError(409, 'Refund is still pending with NTT (PayIntelli). Retry shortly using the same request to confirm.')
    if refund_status != 'SUCCEEDED':
        raise ApiError(502, 'Payment provider returned an unexpected refund status; check order before retrying')
    return _finalize_order_settlement(cur, row, prov_pay or f'pi_{prov_order}', total_paise, 'payintelli', 'payintelli')


def refund(actor, oid, body=None):
    """Issues a full or partial Razorpay or NTT (PayIntelli) refund from the Admin Portal."""
    admin(actor)
    if body is not None and not isinstance(body, dict):
        raise ApiError(400, 'Invalid refund payload')
    payload = body or {}
    if set(payload) - {'request_id', 'amount_paise', 'reason'}:
        raise ApiError(400, 'Unknown refund field')
    oid = identifier(oid)
    rid = identifier(payload.get('request_id'))
    raw_reason = payload.get('reason')
    reason = ''
    if raw_reason is not None:
        if not isinstance(raw_reason, str):
            raise ApiError(400, 'Refund reason must be text')
        reason = raw_reason.strip()
        if len(reason) > 200:
            raise ApiError(400, 'Refund reason must be at most 200 characters')
    raw_amount = payload.get('amount_paise')
    requested_amount = None if raw_amount is None else integer(raw_amount, 1, 100_000_000, 'amount_paise')
    with get_db_cursor() as cur:
        cur.execute('SELECT * FROM payment_orders WHERE id=%s FOR UPDATE', (oid,))
        row = cur.fetchone()
        if not row:
            raise ApiError(404, 'Order not found')
        if row.get('demo'):
            raise ApiError(409, 'Legacy demo orders cannot be refunded')
        if row['status'] == 'refunded':
            raise ApiError(409, 'Order is already fully refunded')
        if row['status'] not in ('paid', 'partially_refunded'):
            raise ApiError(409, 'Only paid or partially refunded orders can be refunded')
        total_paise = int(row['total_paise'])
        current_refunded = int(row.get('refunded_paise') or 0)
        remaining_paise = total_paise - current_refunded
        if remaining_paise <= 0:
            raise ApiError(409, 'Order is already fully refunded')

        prov_pay = str(row.get('provider_payment_id') or '').strip()
        prov_order = str(row.get('provider_order_id') or '').strip()
        is_razorpay = prov_pay.startswith('pay_') or prov_order.startswith('order_')
        if not is_razorpay and _order_provider(row) == 'payintelli':
            return _refund_payintelli_order(cur, row, oid, rid, reason, total_paise, current_refunded, requested_amount)

        config = credentials()
        if 'key_id' not in config or 'key_secret' not in config:
            config = _razorpay_credentials()
        if not prov_pay:
            raise ApiError(409, 'Order does not have a captured payment reference')
        if not re.fullmatch(r'pay_[A-Za-z0-9]+', prov_pay):
            raise ApiError(409, 'Order does not have a valid payment reference')
        if row['mode'] != config['mode']:
            raise ApiError(409, 'Payment mode mismatch')
        amount_paise = remaining_paise if requested_amount is None else requested_amount
        if amount_paise > remaining_paise:
            raise ApiError(409, f'Refund amount exceeds remaining refundable balance (₹{remaining_paise / 100:.2f})')

        existing_items = (provider('GET', f'payments/{prov_pay}/refunds?count=100') or {}).get('items') or []
        active_items = [item for item in existing_items if isinstance(item, dict) and item.get('status') != 'failed']
        provider_refunded_sum = sum(int(item.get('amount') or 0) for item in active_items)
        matching = next((item for item in active_items if (item.get('notes') or {}).get('request_id') == rid), None)
        if matching:
            new_refunded = min(total_paise, max(current_refunded, provider_refunded_sum))
            return _finalize_order_settlement(cur, row, prov_pay, new_refunded, 'razorpay', 'razorpay')

        synced_refunded = max(current_refunded, provider_refunded_sum)
        actual_remaining = total_paise - synced_refunded
        if actual_remaining <= 0:
            raise ApiError(409, 'Order has already been fully refunded on Razorpay; refresh to sync')
        if amount_paise > actual_remaining:
            raise ApiError(409, f'Refund amount exceeds remaining Razorpay refundable balance (₹{actual_remaining / 100:.2f})')

        notes = {
            'payment_order_id': oid,
            'request_id': rid,
            'refunded_by': str(actor.get('id') or ''),
        }
        if reason:
            notes['reason'] = reason
        created_refund = provider('POST', f'payments/{prov_pay}/refund', {
            'amount': amount_paise,
            'notes': notes,
        }) or {}
        if created_refund.get('status') == 'failed':
            raise ApiError(409, 'Refund was rejected by Razorpay')
        created_amount = int(created_refund.get('amount') or amount_paise)
        new_refunded = min(total_paise, synced_refunded + created_amount)
        return _finalize_order_settlement(cur, row, prov_pay, new_refunded, 'razorpay', 'razorpay')


def webhook(event):
    config = credentials()
    secret = config.get('webhook_secret')
    if not secret: raise ApiError(503, 'Payment webhook is not configured')
    raw = event.get('body') or ''
    try: raw = base64.b64decode(raw, validate=True) if event.get('isBase64Encoded') else raw.encode()
    except (ValueError, AttributeError): raise ApiError(400, 'Invalid webhook body')
    if len(raw) > 200000: raise ApiError(413, 'Webhook too large')
    headers = {k.lower(): v for k, v in (event.get('headers') or {}).items()}
    expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    supplied = str(headers.get('x-razorpay-signature', ''))
    if not re.fullmatch(r'[a-fA-F0-9]{64}', supplied) or not hmac.compare_digest(expected, supplied): raise ApiError(400, 'Invalid webhook signature')
    try: body = json.loads(raw)
    except ValueError: raise ApiError(400, 'Invalid webhook JSON')
    if not isinstance(body, dict): raise ApiError(400, 'Webhook must be an object')
    event_id = headers.get('x-razorpay-event-id')
    if not isinstance(event_id, str) or not 1 <= len(event_id) <= 200: raise ApiError(400, 'Webhook event ID is required')
    digest = hashlib.sha256(raw).hexdigest()
    previous = execute_query('SELECT body_sha256 FROM payment_webhook_events WHERE event_id=%s', (event_id,), fetch='one')
    if previous:
        if previous['body_sha256'] != digest: raise ApiError(409, 'Webhook event ID conflict')
        return {'received': True, 'duplicate': True}
    kind = body.get('event', '')
    payload = body.get('payload') or {}
    payment = (payload.get('payment') or {}).get('entity')
    pid = None
    if kind in ('payment.captured', 'order.paid', 'payment.failed') and isinstance(payment, dict):
        pid = payment.get('id', '')
    elif kind in ('refund.processed', 'refund.created'):
        pid = ((payload.get('refund') or {}).get('entity') or {}).get('payment_id', '')
    if pid is not None and not re.fullmatch(r'pay_[A-Za-z0-9]+', str(pid)): raise ApiError(400, 'Invalid payment ID')
    stored = execute_query('''INSERT INTO payment_webhook_events(event_id,event_type,body_sha256,payment_id,processed_at)
        VALUES(%s,%s,%s,%s,CASE WHEN %s IS NULL THEN now() ELSE NULL END)
        ON CONFLICT(event_id) DO UPDATE SET event_id=EXCLUDED.event_id RETURNING body_sha256''',
        (event_id, kind, digest, pid, pid), fetch='one')
    if stored['body_sha256'] != digest: raise ApiError(409, 'Webhook event ID conflict')
    return {'received': True}


def payintelli_webhook(event):
    """Receives signed PayIntelli S2S webhook (PI-Signature: sha256=<hex_hmac>) and settles orders."""
    config = payintelli_credentials()
    secret = config.get('webhook_secret')
    if not secret:
        raise ApiError(503, 'PayIntelli webhook is not configured')
    raw = event.get('body') or ''
    try:
        raw = base64.b64decode(raw, validate=True) if event.get('isBase64Encoded') else raw.encode()
    except (ValueError, AttributeError):
        raise ApiError(400, 'Invalid webhook body')
    if len(raw) > 200000:
        raise ApiError(413, 'Webhook too large')
    headers = {k.lower(): v for k, v in (event.get('headers') or {}).items()}
    allowed_wh_keys = [str(k).strip() for k in (config.get('webhook_api_keys') or []) if str(k).strip()]
    single_wh_key = str(config.get('webhook_api_key') or '').strip()
    if single_wh_key and single_wh_key not in allowed_wh_keys:
        allowed_wh_keys.append(single_wh_key)
    if allowed_wh_keys:
        supplied_api_key = str(headers.get('pi-api-key', '')).strip()
        if not supplied_api_key or not any(hmac.compare_digest(k, supplied_api_key) for k in allowed_wh_keys):
            raise ApiError(401, 'Invalid webhook API key')
    supplied = str(headers.get('pi-signature', '')).strip()
    expected = 'sha256=' + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not supplied.startswith('sha256=') or len(supplied) != 71 or not hmac.compare_digest(expected, supplied.lower()):
        raise ApiError(400, 'Invalid webhook signature')
    try:
        body = json.loads(raw)
    except ValueError:
        raise ApiError(400, 'Invalid webhook JSON')
    if not isinstance(body, dict):
        raise ApiError(400, 'Webhook must be an object')
    digest = hashlib.sha256(raw).hexdigest()
    checkout_id = str(body.get('checkoutId') or '').strip()
    txn_id = str(body.get('providerTransactionId') or body.get('transactionId') or '').strip()
    kind = str(body.get('event') or body.get('status') or 'payintelli.event')
    event_id = f"pi:{checkout_id}:{txn_id}:{kind}:{digest[:16]}"
    previous = execute_query('SELECT body_sha256 FROM payment_webhook_events WHERE event_id=%s', (event_id,), fetch='one')
    if previous:
        if previous['body_sha256'] != digest:
            raise ApiError(409, 'Webhook event ID conflict')
        return {'received': True, 'duplicate': True}
    stored = execute_query('''INSERT INTO payment_webhook_events(event_id,event_type,body_sha256,payment_id,processed_at)
        VALUES(%s,%s,%s,%s,NULL) ON CONFLICT(event_id) DO UPDATE SET event_id=EXCLUDED.event_id RETURNING body_sha256''',
        (event_id, kind[:100], digest, checkout_id or None), fetch='one')
    if stored['body_sha256'] != digest:
        raise ApiError(409, 'Webhook event ID conflict')
    try:
        apply_payintelli_payment(body)
        execute_query('UPDATE payment_webhook_events SET processed_at=now(),attempts=attempts+1 WHERE event_id=%s', (event_id,), fetch='none')
    except ApiError as exc:
        if exc.status < 500:
            raise
    return {'received': True}


def worker(event, context):
    """Durable webhook inbox plus pending-order reconciliation for missed callbacks."""
    if not enabled(): return {'disabled': True}
    processed = 0
    for _ in range(20):
        if context and context.get_remaining_time_in_millis() < 12000: break
        with get_db_cursor() as cur:
            cur.execute('''SELECT * FROM payment_webhook_events WHERE processed_at IS NULL AND next_attempt_at<=now()
                ORDER BY next_attempt_at FOR UPDATE SKIP LOCKED LIMIT 1''')
            row = cur.fetchone()
            if not row: break
            try:
                pid = str(row.get('payment_id') or '')
                if str(row.get('event_id') or '').startswith('pi:'):
                    if pid and payintelli_enabled():
                        cur.execute('SELECT * FROM payment_orders WHERE provider_order_id=%s', (pid,))
                        po = cur.fetchone()
                        if po:
                            _reconcile_payintelli_order(po, pid, payintelli_credentials())
                else:
                    apply_payment(provider('GET', 'payments/' + pid))
            except ApiError:
                cur.execute("UPDATE payment_webhook_events SET attempts=attempts+1,next_attempt_at=now()+interval '2 minutes' * LEAST(60,power(2,LEAST(attempts,6))) WHERE event_id=%s", (row['event_id'],))
            else:
                cur.execute('UPDATE payment_webhook_events SET processed_at=now(),attempts=attempts+1 WHERE event_id=%s', (row['event_id'],))
                processed += 1
    rows = execute_query('''SELECT id,user_id FROM payment_orders WHERE status='pending' AND provider_order_id IS NOT NULL
        AND created_at>now()-interval '10 days' ORDER BY updated_at LIMIT 20''', fetch='all') or []
    for row in rows:
        if context and context.get_remaining_time_in_millis() < 12000: break
        try:
            reconcile({'id': str(row['user_id']), 'admin': False}, str(row['id']))
        except ApiError:
            pass  # Remains pending for the next scheduled pass; never assume payment failure.
        execute_query('UPDATE payment_orders SET updated_at=now() WHERE id=%s', (row['id'],), fetch='none')
    backlog = execute_query("SELECT count(*) AS count,COALESCE(EXTRACT(EPOCH FROM now()-min(received_at)),0) AS age FROM payment_webhook_events WHERE processed_at IS NULL", fetch='one')
    print(json.dumps({'_aws': {'Timestamp': int(time.time() * 1000), 'CloudWatchMetrics': [{'Namespace': 'AI4Impact/Payments', 'Dimensions': [['Service']], 'Metrics': [{'Name': 'WebhookBacklogAge', 'Unit': 'Seconds'}, {'Name': 'WebhookBacklog', 'Unit': 'Count'}]}]},
        'Service': 'checkout', 'WebhookBacklogAge': float(backlog['age']), 'WebhookBacklog': int(backlog['count'])}))
    return {'processed_events': processed}
