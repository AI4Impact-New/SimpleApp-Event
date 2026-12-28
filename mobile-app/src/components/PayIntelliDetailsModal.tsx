import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { api, type MyProfile } from '@/services/api';
import { apiErrorMessage } from '@/services/apiErrors';
import { authService } from '@/services/auth';
import { borderRadius, colors, palette, spacing } from '@/theme/colors';

function splitName(fullName?: string | null): { firstName: string; lastName: string } {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export const PAYINTELLI_PHONE_PATTERN = /^\+?[1-9]\d{9,14}$/;

export function normalizePhoneForPayIntelli(rawPhone: string): string {
  let cleaned = rawPhone.trim().replace(/[\s\-()]+/g, '');
  if (cleaned.startsWith('+0')) {
    cleaned = '+' + cleaned.slice(2).replace(/^0+/, '');
  } else if (!cleaned.startsWith('+')) {
    cleaned = cleaned.replace(/^0+/, '');
  }
  return cleaned;
}

export function hasRequiredPayIntelliDetails(profile?: Partial<MyProfile> | null): boolean {
  if (!profile) return false;
  const { firstName, lastName } = splitName(profile.name);
  const cleanPhone = normalizePhoneForPayIntelli(profile.phone ?? '');
  const zip = (profile.postal_code ?? '').trim();
  return Boolean(
    firstName &&
      lastName &&
      PAYINTELLI_PHONE_PATTERN.test(cleanPhone) &&
      (profile.address ?? '').trim() &&
      (profile.city ?? '').trim() &&
      (profile.state ?? '').trim() &&
      /^[A-Za-z0-9\s-]{3,10}$/.test(zip)
  );
}

interface PayIntelliDetailsModalProps {
  visible: boolean;
  profile?: Partial<MyProfile> | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function PayIntelliDetailsModal({ visible, profile, onClose, onSaved }: PayIntelliDetailsModalProps) {
  const queryClient = useQueryClient();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    const { firstName: fn, lastName: ln } = splitName(profile?.name);
    setFirstName(fn);
    setLastName(ln);
    setPhone(profile?.phone ?? '');
    setAddress(profile?.address ?? '');
    setCity(profile?.city ?? '');
    setStateName(profile?.state ?? '');
    setPostalCode(profile?.postal_code ?? '');
    setError('');
  }, [visible, profile]);

  const handleSave = async () => {
    const fn = firstName.trim();
    const ln = lastName.trim();
    const cleanPhone = normalizePhoneForPayIntelli(phone);
    const addr = address.trim();
    const cityTrimmed = city.trim();
    const stateTrimmed = stateName.trim();
    const zip = postalCode.trim().replace(/\s+/g, ' ');

    if (!fn) {
      setError('First name is required.');
      return;
    }
    if (!ln) {
      setError('Last name is required.');
      return;
    }
    if (!PAYINTELLI_PHONE_PATTERN.test(cleanPhone)) {
      setError('Enter 10–15 digits without spaces (optional leading +), e.g. 9876543210 or +919876543210.');
      return;
    }
    if (!addr) {
      setError('Address is required.');
      return;
    }
    if (!cityTrimmed) {
      setError('City is required.');
      return;
    }
    if (!stateTrimmed) {
      setError('State is required.');
      return;
    }
    if (!/^[A-Za-z0-9\s-]{3,10}$/.test(zip)) {
      setError('Postal code must be 3–10 letters or digits (spaces/hyphens allowed).');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const fullName = `${fn} ${ln}`;
      const updated = await api.updateMyProfile({
        name: fullName,
        phone: cleanPhone,
        address: addr,
        city: cityTrimmed,
        state: stateTrimmed,
        postal_code: zip,
      });
      await authService.updateStoredUserData({
        name: updated?.name ?? fullName,
        given_name: fn,
        family_name: ln,
        phone: updated?.phone ?? cleanPhone,
        address: updated?.address ?? addr,
        postal_code: updated?.postal_code ?? zip,
      });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      await onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not save billing details. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => !saving && onClose()}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Billing details</Text>
              <Text style={styles.subtitle}>Required to open secure checkout.</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel="Close billing details"
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={colors.error} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.row}>
              <View style={[styles.field, { flex: 1 }]}>
                <Text style={styles.label}>First name *</Text>
                <TextInput
                  style={styles.input}
                  value={firstName}
                  onChangeText={setFirstName}
                  placeholder="First name"
                  placeholderTextColor={colors.textMuted}
                  editable={!saving}
                  autoCapitalize="words"
                />
              </View>
              <View style={[styles.field, { flex: 1 }]}>
                <Text style={styles.label}>Last name *</Text>
                <TextInput
                  style={styles.input}
                  value={lastName}
                  onChangeText={setLastName}
                  placeholder="Last name"
                  placeholderTextColor={colors.textMuted}
                  editable={!saving}
                  autoCapitalize="words"
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Phone number *</Text>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                placeholder="e.g. 9876543210 or +919876543210"
                placeholderTextColor={colors.textMuted}
                keyboardType="phone-pad"
                editable={!saving}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Address *</Text>
              <TextInput
                style={[styles.input, styles.multilineInput]}
                value={address}
                onChangeText={setAddress}
                placeholder="Street address, area"
                placeholderTextColor={colors.textMuted}
                multiline
                numberOfLines={2}
                editable={!saving}
              />
            </View>

            <View style={styles.row}>
              <View style={[styles.field, { flex: 1 }]}>
                <Text style={styles.label}>City *</Text>
                <TextInput
                  style={styles.input}
                  value={city}
                  onChangeText={setCity}
                  placeholder="City"
                  placeholderTextColor={colors.textMuted}
                  editable={!saving}
                  autoCapitalize="words"
                />
              </View>
              <View style={[styles.field, { flex: 1 }]}>
                <Text style={styles.label}>State *</Text>
                <TextInput
                  style={styles.input}
                  value={stateName}
                  onChangeText={setStateName}
                  placeholder="State"
                  placeholderTextColor={colors.textMuted}
                  editable={!saving}
                  autoCapitalize="words"
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Zip / Postal code *</Text>
              <TextInput
                style={styles.input}
                value={postalCode}
                onChangeText={setPostalCode}
                placeholder="e.g. 560001"
                placeholderTextColor={colors.textMuted}
                keyboardType="default"
                maxLength={10}
                editable={!saving}
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={saving}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.submitBtn, saving && styles.disabled]}
              onPress={() => void handleSave()}
              disabled={saving}
              accessibilityRole="button"
            >
              {saving ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text style={styles.submitText}>Pay</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '90%',
    backgroundColor: colors.white,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: palette.slate200,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: palette.slate200,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    color: colors.textSecondary,
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: colors.error,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  field: {
    marginBottom: spacing.md,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: palette.slate300,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.white,
  },
  multilineInput: {
    minHeight: 60,
    textAlignVertical: 'top',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: palette.slate200,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: palette.slate300,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  submitBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primary,
    minWidth: 160,
    alignItems: 'center',
  },
  submitText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.white,
  },
  disabled: {
    opacity: 0.65,
  },
});
