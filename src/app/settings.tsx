import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';

import { ThemedText } from '@/src/components/ThemedText';
import { getSettings, initDb, updateSettings, type Settings } from '@/src/db';
import { apiBaseUrl } from '@/src/features/classify/client';
import {
  SMART_SORTING_NOTICE_BODY,
  SMART_SORTING_NOTICE_TITLE,
  smartStatusText,
} from '@/src/features/classify/privacyNotice';
import { runSmartSortingOnce } from '@/src/features/classify/smartSorting';
import { requestReminderPermission, syncRemindersOnce } from '@/src/features/notifications/native';
import { useScanState } from '@/src/features/import/useScanState';
import { colors, labels, radii, spacing } from '@/src/theme/tokens';

const LEAD_OPTIONS = [6, 12, 24, 48];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="label" style={styles.sectionTitle}>
        {title}
      </ThemedText>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

/** Settings. Smart sorting (task 13); reminders (task 17). Data tools come in task 21. */
export default function SettingsScreen() {
  const scan = useScanState();
  const [settings, setSettings] = useState<Settings | null>(null);
  const isWeb = Platform.OS === 'web';
  const configured = apiBaseUrl() !== undefined;

  const reload = useCallback(async () => {
    if (isWeb) return;
    await initDb();
    setSettings(await getSettings());
  }, [isWeb]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial async load
    void reload();
  }, [reload]);

  const setSmartSorting = (on: boolean) => {
    if (!on) {
      void updateSettings({ smartSortingEnabled: false }).then(reload);
      return;
    }
    Alert.alert(SMART_SORTING_NOTICE_TITLE, SMART_SORTING_NOTICE_BODY, [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Turn on',
        onPress: () => {
          void updateSettings({ smartSortingEnabled: true, smartSortingNoticeSeen: true })
            .then(reload)
            .then(() => runSmartSortingOnce());
        },
      },
    ]);
  };

  const setReminders = async (on: boolean) => {
    if (!on) {
      await updateSettings({ notificationsEnabled: false });
      await reload();
      void syncRemindersOnce();
      return;
    }
    const granted = await requestReminderPermission();
    if (!granted) {
      await updateSettings({ notificationsEnabled: false });
      await reload();
      Alert.alert(
        'Notifications are off',
        'Allow notifications for Expo Go / Second Look in Settings to get reminders. Everything else works without them.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ]
      );
      return;
    }
    await updateSettings({ notificationsEnabled: true });
    await reload();
    void syncRemindersOnce();
  };

  const setLeadHours = async (hours: number) => {
    await updateSettings({ reminderLeadHours: hours });
    await reload();
    void syncRemindersOnce();
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: labels.settings }} />

      <Section title="Smart sorting">
        <View style={styles.row}>
          <View style={styles.rowText}>
            <ThemedText type="body">Sort with AI</ThemedText>
            <ThemedText type="caption" style={styles.muted}>
              Files your screenshots into deals, events, places and more, and says why you saved
              each one. Off by default.
            </ThemedText>
          </View>
          <Switch
            value={settings?.smartSortingEnabled ?? false}
            onValueChange={setSmartSorting}
            disabled={isWeb || !settings}
            trackColor={{ true: colors.accentDark, false: colors.border }}
            thumbColor={settings?.smartSortingEnabled ? colors.accent : colors.stone}
            accessibilityLabel="Smart sorting"
          />
        </View>
        <ThemedText type="caption" style={styles.muted}>
          {isWeb
            ? 'Smart sorting works in the phone app.'
            : settings?.smartSortingEnabled
              ? smartStatusText(scan.smartStatus, configured) +
                (scan.smartDetail ? ` (${scan.smartDetail})` : '')
              : 'Nothing leaves your phone while this is off.'}
        </ThemedText>
      </Section>

      <Section title="Reminders">
        <View style={styles.row}>
          <View style={styles.rowText}>
            <ThemedText type="body">Remind me</ThemedText>
            <ThemedText type="caption" style={styles.muted}>
              A notification before a deal ends or an event happens, plus a 9:00 morning nudge only
              when something is coming up. Stays on your phone.
            </ThemedText>
          </View>
          <Switch
            value={settings?.notificationsEnabled ?? false}
            onValueChange={(v) => void setReminders(v)}
            disabled={isWeb || !settings}
            trackColor={{ true: colors.accentDark, false: colors.border }}
            thumbColor={settings?.notificationsEnabled ? colors.accent : colors.stone}
            accessibilityLabel="Reminders"
          />
        </View>
        {settings?.notificationsEnabled ? (
          <View style={styles.leadBlock}>
            <ThemedText type="caption" style={styles.muted}>
              Remind me this long before
            </ThemedText>
            <View style={styles.chips}>
              {LEAD_OPTIONS.map((h) => {
                const active = settings.reminderLeadHours === h;
                return (
                  <Pressable
                    key={h}
                    onPress={() => void setLeadHours(h)}
                    style={[styles.chip, active && styles.chipActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${h} hours before`}
                  >
                    <ThemedText
                      type="caption"
                      style={active ? styles.chipTextActive : styles.muted}
                    >
                      {h} h
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
        {isWeb ? (
          <ThemedText type="caption" style={styles.muted}>
            Reminders work in the phone app.
          </ThemedText>
        ) : null}
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg },
  section: { gap: spacing.sm },
  sectionTitle: { color: colors.stone, letterSpacing: 0.5 },
  card: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowText: { flex: 1, gap: spacing.xs },
  muted: { color: colors.textMuted },
  leadBlock: { gap: spacing.sm },
  chips: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.surfaceRaised },
  chipTextActive: { color: colors.accent, fontWeight: '600' },
});
