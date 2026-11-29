import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/src/components/ThemedText';
import { getSettings, initDb, updateSettings, type Settings } from '@/src/db';
import { apiBaseUrl } from '@/src/features/classify/client';
import {
  SMART_SORTING_NOTICE_BODY,
  SMART_SORTING_NOTICE_TITLE,
  smartStatusText,
} from '@/src/features/classify/privacyNotice';
import { runSmartSortingOnce } from '@/src/features/classify/smartSorting';
import { useScanState } from '@/src/features/import/useScanState';
import { colors, labels, radii, spacing } from '@/src/theme/tokens';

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
              ? smartStatusText(scan.smartStatus, configured)
              : 'Nothing leaves your phone while this is off.'}
        </ThemedText>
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
});
