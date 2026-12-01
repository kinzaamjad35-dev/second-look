/**
 * Big "Sort with AI" card at the top of the Library: the main feature, front and centre.
 * Shows live progress (percent, done, left) and a large Sort now / Pause button.
 */
import { Ionicons } from '@expo/vector-icons';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/src/components/ThemedText';
import { getSettings, initDb, updateSettings } from '@/src/db';
import { useScanState } from '@/src/features/import/useScanState';
import { colors, radii, spacing } from '@/src/theme/tokens';

import { apiBaseUrl } from './client';
import { runSmartSortingOnce, stopSmartSorting } from './smartSorting';

export function SortCard() {
  const scan = useScanState();
  const [enabled, setEnabled] = useState<boolean | null>(null);

  const reload = useCallback(async () => {
    try {
      await initDb();
      setEnabled((await getSettings()).smartSortingEnabled);
    } catch {
      setEnabled(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial async load
    void reload();
  }, [reload, scan.smartStatus]);

  // Keep the screen awake while sorting, so iOS does not pause the app mid-run.
  const isRunning = scan.smartStatus === 'running';
  useEffect(() => {
    if (Platform.OS === 'web' || !isRunning) return;
    void activateKeepAwakeAsync('smart-sorting').catch(() => {});
    return () => {
      void Promise.resolve(deactivateKeepAwake('smart-sorting')).catch(() => {});
    };
  }, [isRunning]);

  if (Platform.OS === 'web' || enabled === null) return null;

  const running = scan.smartStatus === 'running';
  const done = scan.smartDone ?? 0;
  const left = scan.smartLeft ?? 0;
  const total = done + left;
  const pct = total > 0 ? Math.floor((done / total) * 100) : 0;

  const start = async () => {
    await initDb();
    await updateSettings({ smartSortingEnabled: true, smartSortingNoticeSeen: true });
    setEnabled(true);
    void runSmartSortingOnce();
  };
  const pause = async () => {
    stopSmartSorting();
    await updateSettings({ smartSortingEnabled: false });
    setEnabled(false);
  };

  let title = 'Sort with AI';
  let detail = 'Files your screenshots into deals, events, places and more, and says why you saved each one.';
  if (!apiBaseUrl()) detail = 'The sorting server is not set up yet.';
  else if (running) {
    title = total > 0 ? `Sorting ${pct}%` : 'Sorting…';
    detail = total > 0 ? `${done} done, ${left} left` : 'Getting your screenshots ready…';
  } else if (enabled && scan.smartStatus === 'done') {
    title = 'All sorted';
    detail = done > 0 ? `${done} screenshots filed.` : 'Everything is filed.';
  } else if (enabled && scan.smartStatus === 'rate-limited') {
    title = total > 0 ? `Paused at ${pct}%` : 'AI is busy';
    detail = `The AI service is busy. ${left} left. Tap to try again.`;
  } else if (enabled && scan.smartStatus === 'offline-or-error') {
    title = total > 0 ? `Stopped at ${pct}%` : 'Could not sort';
    detail = `Could not reach the sorting server${scan.smartDetail ? ` (${scan.smartDetail})` : ''}. Tap to try again.`;
  } else if (!enabled && total > 0) {
    title = `Paused at ${pct}%`;
    detail = `${done} done, ${left} left.`;
  }

  const showBar = total > 0 && (running || left > 0 || done > 0);
  const buttonLabel = running ? 'Pause' : enabled && left === 0 && scan.smartStatus === 'done' ? 'Sort again' : 'Sort now';
  const onPress = running ? pause : start;

  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.top}>
        <Ionicons name="sparkles" size={32} color={colors.accent} />
        <View style={styles.text}>
          <ThemedText type="heading" style={styles.title}>
            {title}
          </ThemedText>
          <ThemedText type="small" style={styles.detail}>
            {detail}
          </ThemedText>
        </View>
      </View>
      {showBar ? (
        <View
          style={styles.track}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: pct }}
        >
          <View style={[styles.fill, { width: `${pct}%` }]} />
        </View>
      ) : null}
      {apiBaseUrl() ? (
        <Pressable
          onPress={() => void onPress()}
          style={({ pressed }) => [styles.button, running && styles.buttonGhost, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={buttonLabel}
        >
          <Ionicons
            name={running ? 'pause' : 'sparkles'}
            size={22}
            color={running ? colors.accent : colors.background}
          />
          <ThemedText type="label" style={running ? styles.buttonTextGhost : styles.buttonText}>
            {buttonLabel}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: spacing.md,
    padding: spacing.lg,
    gap: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surfaceRaised,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  text: { flex: 1, gap: spacing.xs },
  title: { color: colors.text },
  detail: { color: colors.textMuted },
  track: {
    height: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: colors.accent, borderRadius: radii.pill },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
  buttonGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.accent },
  pressed: { opacity: 0.8 },
  buttonText: { color: colors.background, fontSize: 18, fontWeight: '700' },
  buttonTextGhost: { color: colors.accent, fontSize: 18, fontWeight: '700' },
});
