import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { colors } from '@/theme/colors';

export type PaymentWebViewRequest = {
  title?: string;
  html?: string;
  url?: string;
  baseUrl?: string;
  injectedJavaScript?: string;
  injectedJavaScriptBeforeContentLoaded?: string;
};

export type PaymentWebViewMessage =
  | { type: 'success'; data?: any }
  | { type: 'failed'; error?: any }
  | { type: 'error'; message?: string }
  | { type: 'dismiss' }
  | { type: 'submitting' };

type ActiveSession = {
  request: PaymentWebViewRequest;
  resolve: (msg: PaymentWebViewMessage) => void;
};

type Listener = (session: ActiveSession | null) => void;

let currentListener: Listener | null = null;
let pendingResolve: ((msg: PaymentWebViewMessage) => void) | null = null;

export function openPaymentWebView(request: PaymentWebViewRequest): Promise<PaymentWebViewMessage> {
  if (pendingResolve) {
    pendingResolve({ type: 'dismiss' });
    pendingResolve = null;
  }
  return new Promise((resolve) => {
    pendingResolve = resolve;
    if (!currentListener) {
      pendingResolve = null;
      resolve({ type: 'error', message: 'Checkout WebView is not mounted.' });
      return;
    }
    currentListener({ request, resolve });
  });
}

export function PaymentWebViewHost() {
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [loading, setLoading] = useState(true);
  const settledRef = useRef(false);
  const submittingRef = useRef(false);
  const submitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSubmitTimer = () => {
    if (submitTimerRef.current) {
      clearTimeout(submitTimerRef.current);
      submitTimerRef.current = null;
    }
  };

  useEffect(() => {
    currentListener = (next) => {
      clearSubmitTimer();
      settledRef.current = false;
      submittingRef.current = false;
      setLoading(true);
      setSession(next);
    };
    return () => {
      clearSubmitTimer();
      currentListener = null;
    };
  }, []);

  const finish = (msg: PaymentWebViewMessage) => {
    if (settledRef.current || !session) return;
    clearSubmitTimer();
    settledRef.current = true;
    submittingRef.current = false;
    const resolve = session.resolve;
    if (pendingResolve === resolve) pendingResolve = null;
    setSession(null);
    resolve(msg);
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    if (__DEV__) {
      console.log('[PaymentWebView] message:', event.nativeEvent.data);
    }
    try {
      const parsed = JSON.parse(event.nativeEvent.data) as PaymentWebViewMessage;
      if (parsed && typeof parsed.type === 'string') {
        if (parsed.type === 'submitting') {
          submittingRef.current = true;
          clearSubmitTimer();
          // Fallback in case onLoadEnd does not fire after the form POST.
          submitTimerRef.current = setTimeout(() => {
            finish({ type: 'success' });
          }, 3000);
          return;
        }
        finish(parsed);
      }
    } catch {
      // Ignore non-JSON messages from third-party SDK scripts
    }
  };

  const maybeFinishFromReturnUrl = (url: string): boolean => {
    if (!url || !/[?&]payment_provider=payintelli\b/i.test(url)) return false;
    if (/[?&]payment_status=cancelled\b/i.test(url)) {
      finish({ type: 'dismiss' });
      return true;
    }
    if (/[?&]payment_status=failed\b/i.test(url)) {
      finish({ type: 'failed', error: { description: 'Payment was declined or failed.' } });
      return true;
    }
    finish({ type: 'success' });
    return true;
  };

  const handleShouldStartLoad = (navState: { url: string }) => {
    const { url } = navState;
    if (maybeFinishFromReturnUrl(url)) {
      return false;
    }
    if (!url || url === 'about:blank' || /^https?:\/\//i.test(url)) {
      return true;
    }
    // Hand off UPI / bank app deep links (upi://, tez://, phonepe://, paytmmp://, etc.)
    Linking.openURL(url).catch(() => {});
    return false;
  };

  return (
    <Modal
      visible={!!session}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => finish({ type: 'dismiss' })}
    >
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>{session?.request.title || 'Secure Checkout'}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close checkout"
            onPress={() => finish({ type: 'dismiss' })}
            style={styles.closeBtn}
            hitSlop={8}
          >
            <Ionicons name="close" size={22} color={colors.text} />
          </Pressable>
        </View>
        <View style={styles.webWrap}>
          {session ? (
            <WebView
              source={
                session.request.html
                  ? { html: session.request.html, baseUrl: session.request.baseUrl || 'https://checkout.ai4impact.local' }
                  : { uri: session.request.url || 'about:blank' }
              }
              onMessage={handleMessage}
              onLoadEnd={(e) => {
                setLoading(false);
                if (__DEV__) {
                  console.log('[PaymentWebView] loadEnd:', e.nativeEvent?.url, 'submitting=', submittingRef.current);
                }
                if (submittingRef.current) {
                  clearSubmitTimer();
                  submitTimerRef.current = setTimeout(() => {
                    finish({ type: 'success' });
                  }, 300);
                }
              }}
              onNavigationStateChange={(navState) => {
                if (__DEV__) {
                  console.log('[PaymentWebView] nav:', navState.url, 'loading=', navState.loading);
                }
                if (maybeFinishFromReturnUrl(navState.url)) return;
                if (
                  !submittingRef.current &&
                  /^https:\/\/checkout-api[^/]*\.payintelli\.com\//i.test(navState.url)
                ) {
                  submittingRef.current = true;
                  clearSubmitTimer();
                  submitTimerRef.current = setTimeout(() => {
                    finish({ type: 'success' });
                  }, 3000);
                }
              }}
              onHttpError={(e) => {
                if (__DEV__) {
                  console.warn('[PaymentWebView] httpError:', e.nativeEvent?.statusCode, e.nativeEvent?.url);
                }
              }}
              onError={(e) => {
                if (__DEV__) {
                  console.warn('[PaymentWebView] error:', e.nativeEvent);
                }
                finish({ type: 'error', message: 'Could not load secure checkout.' });
              }}
              onShouldStartLoadWithRequest={handleShouldStartLoad}
              injectedJavaScript={session.request.injectedJavaScript}
              injectedJavaScriptBeforeContentLoaded={session.request.injectedJavaScriptBeforeContentLoaded}
              originWhitelist={['*']}
              javaScriptEnabled
              domStorageEnabled
              thirdPartyCookiesEnabled
              sharedCookiesEnabled
              mixedContentMode="compatibility"
              setSupportMultipleWindows={false}
              style={styles.webview}
            />
          ) : null}
          {loading ? (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.white,
  },
  title: { fontSize: 16, fontWeight: '600', color: colors.text },
  closeBtn: { padding: 4 },
  webWrap: { flex: 1, position: 'relative' },
  webview: { flex: 1, backgroundColor: colors.white },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.7)',
  },
});
