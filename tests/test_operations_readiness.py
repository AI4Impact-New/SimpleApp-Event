import pytest
from learning import operations, payments
from learning.validation import ApiError

@pytest.mark.parametrize('providers,mode,status', [([], None, 'demo_only'), (['razorpay'],'test','configured'), (['razorpay'],'live','configured'), (['payintelli'],None,'configuration_required')])
def test_readiness_reports_actual_payment_configuration(monkeypatch, providers, mode, status):
    monkeypatch.setattr(operations, 'execute_query', lambda *a, **k: {})
    monkeypatch.setattr(payments, 'available_providers', lambda: providers)
    def credentials():
        if mode is None:
            raise ApiError(503, 'Missing credentials')
        return {'mode':mode, 'key_secret':'never-return-this'}
    monkeypatch.setattr(payments, 'credentials', credentials)
    result=operations.readiness({'admin':True})
    assert result['payments']==status
    assert result['payment_mode']==mode
    assert result['payment_providers']==providers
    assert 'key_secret' not in str(result)
