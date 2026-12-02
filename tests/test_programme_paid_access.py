import uuid
import pytest
from test_programme_integration import schema, data, DSN
from shared.db import get_db_cursor, execute_query
from programme import scheduling, career, common
from learning import payments
from learning.validation import ApiError
pytestmark=pytest.mark.skipif(not DSN,reason='Requires isolated PostgreSQL')


def order(data, status='pending', title='Programme+ · QA Course'):
    oid,rid,provider=str(uuid.uuid4()),str(uuid.uuid4()),'order_'+uuid.uuid4().hex
    execute_query('''INSERT INTO payment_orders(id,request_id,user_id,course_id,course_title,buyer_name,buyer_email,
        marked_price_paise,discount_bps,discount_paise,total_paise,mode,status,provider_order_id)
        VALUES(%s,%s,%s,%s,%s,'QA','person1@example.invalid',10000,0,0,10000,'test',%s,%s)''',
        (oid,rid,data['student']['id'],data['course'],title,status,provider),fetch='none')
    return oid,provider


def denied(data):
    with pytest.raises(ApiError) as access:
        scheduling.summary(data['student'],data['course'])
    assert access.value.status==403
    with pytest.raises(ApiError):career.jobs(data['student'],{})


def test_paid_policy_is_the_production_default(monkeypatch):
    monkeypatch.delenv('PROGRAMME_REQUIRE_PAID',raising=False)
    assert common.paid_required()


def test_enrollment_or_legacy_entitlement_cannot_bypass_payment(data,monkeypatch):
    monkeypatch.setenv('PROGRAMME_REQUIRE_PAID','true')
    execute_query('INSERT INTO programme_entitlements(user_id,course_id) VALUES(%s,%s)',(data['student']['id'],data['course']),fetch='none')
    denied(data)
    order(data,title='QA Course')
    denied(data)


def test_only_captured_payment_grants_credits_and_full_refund_revokes(data,monkeypatch):
    monkeypatch.setenv('PROGRAMME_REQUIRE_PAID','true')
    monkeypatch.setattr(payments, 'credentials', lambda: {'mode':'test'})
    oid,provider=order(data)
    denied(data)
    payment={'id':'pay_'+uuid.uuid4().hex,'order_id':provider,'status':'failed','captured':False,'amount':10000,'currency':'INR','amount_refunded':0}
    payments.apply_payment(payment);denied(data)
    paid={**payment,'status':'captured','captured':True}
    payments.apply_payment(paid)
    summary=scheduling.summary(data['student'],data['course'])
    assert next(w['balance'] for w in summary['wallets'] if w['kind']=='handholding')==5
    payments.apply_payment(paid)
    assert scheduling.summary(data['student'],data['course'])['wallets']==summary['wallets']
    assert career.jobs(data['student'],{})['items']==[]
    payments.apply_payment({**paid,'amount_refunded':1000})
    assert scheduling.summary(data['student'],data['course'])['wallets']==summary['wallets']
    payments.apply_payment({**paid,'amount_refunded':10000});denied(data)
    assert execute_query('SELECT status FROM course_registrations WHERE user_id=%s AND course_id=%s',(data['student']['id'],data['course']))['status']=='registered'


def test_staff_assignment_remains_independent_of_student_payment(data,monkeypatch):
    monkeypatch.setenv('PROGRAMME_REQUIRE_PAID','true')
    assert scheduling.staff_access(data['teacher'])['courses']
    denied(data)


def test_first_capture_restores_quota_once_and_replay_respects_admin_revocation(data,monkeypatch):
    monkeypatch.setenv('PROGRAMME_REQUIRE_PAID','true')
    monkeypatch.setattr(payments,'credentials',lambda:{'mode':'test'})
    execute_query('INSERT INTO programme_entitlements(user_id,course_id) VALUES(%s,%s)',(data['student']['id'],data['course']),fetch='none')
    execute_query("INSERT INTO programme_wallets(user_id,course_id,kind,balance) VALUES(%s,%s,'handholding',0)",(data['student']['id'],data['course']),fetch='none')
    oid,provider=order(data)
    paid={'id':'pay_'+uuid.uuid4().hex,'order_id':provider,'status':'captured','captured':True,'amount':10000,'currency':'INR','amount_refunded':0}
    payments.apply_payment(paid)
    assert next(w['balance'] for w in scheduling.summary(data['student'],data['course'])['wallets'] if w['kind']=='handholding')==5
    execute_query("UPDATE programme_wallets SET balance=4 WHERE user_id=%s AND course_id=%s AND kind='handholding'",(data['student']['id'],data['course']),fetch='none')
    payments.apply_payment(paid)
    assert next(w['balance'] for w in scheduling.summary(data['student'],data['course'])['wallets'] if w['kind']=='handholding')==4
    execute_query('UPDATE programme_entitlements SET active=false WHERE user_id=%s AND course_id=%s',(data['student']['id'],data['course']),fetch='none')
    payments.apply_payment(paid)
    denied(data)
