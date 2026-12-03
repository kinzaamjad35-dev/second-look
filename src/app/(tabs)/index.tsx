import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  ListRenderItem,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/src/components/ThemedText';
import { SortCard } from '@/src/features/classify/SortCard';
import { ShotCard } from '@/src/features/library/ShotCard';
import {
  dismissManualFallback,
  dismissScanFailures,
  pickAndImportScreenshots,
  runScanOnce,
} from '@/src/features/import';
import { fallbackMessage } from '@/src/features/import/manualFallback';
import { stageLabel } from '@/src/features/import/importErrors';
import type { ScanState } from '@/src/features/import/scanEvents';
import { useScanState } from '@/src/features/import/useScanState';
import {
  groupShots,
  hasAnyCategory,
  toListItems,
  type GroupMode,
  type LibraryListItem,
} from '@/src/features/library/grouping';
import { useLibraryShots } from '@/src/features/library/useLibraryShots';
import { useGate } from '@/src/features/privacy/useGate';
import { colors, labels, layout, radii, spacing } from '@/src/theme/tokens';

// Column width drives item width — keep it in sync with ShotCard's CARD_WIDTH.
const NUM_COLUMNS = layout.gridColumns; // 2
const GAP = layout.gridGap; // 12

const MODES: Array<{ key: GroupMode; label: string }> = [
  { key: 'category', label: 'By category' },
  { key: 'date', label: 'By date' },
];

function ListHeader({
  count,
  isDemo,
  scanning,
  mode,
  onModeChange,
  unsortedHint,
  onOpenSettings,
}: {
  count: number;
  isDemo: boolean;
  scanning: boolean;
  mode: GroupMode;
  onModeChange: (mode: GroupMode) => void;
  unsortedHint: boolean;
  onOpenSettings: () => void;
}) {
  const meta = isDemo
    ? `${count} shots · demo`
    : scanning
      ? `${count} shots · raising more from the grave…`
      : `${count} shots`;
  return (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <ThemedText type="heading" style={styles.headerTitle}>
          {labels.library}
        </ThemedText>
        <Pressable
          onPress={onOpenSettings}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          hitSlop={12}
        >
          <Ionicons name="settings-outline" size={24} color={colors.textMuted} />
        </Pressable>
      </View>
      <ThemedText type="caption" style={styles.headerMeta}>
        {meta}
      </ThemedText>
      {count > 0 ? (
        <View style={styles.modeRow} accessibilityRole="tablist">
          {MODES.map((m) => {
            const active = m.key === mode;
            return (
              <Pressable
                key={m.key}
                onPress={() => onModeChange(m.key)}
                style={[styles.modeChip, active && styles.modeChipActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={m.label}
              >
                <ThemedText type="caption" style={active ? styles.modeTextActive : styles.modeText}>
                  {m.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {!isDemo ? <SortCard /> : null}
    </View>
  );
}

function EmptyState({
  scanning,
  showFallback,
  fallbackCopy,
  picking,
  onPick,
  onDismissFallback,
}: {
  scanning: boolean;
  showFallback: boolean;
  fallbackCopy: string | null;
  picking: boolean;
  onPick: () => void;
  onDismissFallback: () => void;
}) {
  return (
    <View style={styles.empty}>
      <ThemedText type="body" style={styles.emptyText}>
        {scanning ? 'Looking for your screenshots…' : 'No screenshots yet.'}
      </ThemedText>
      <ThemedText type="small" style={styles.emptyMeta}>
        {scanning
          ? 'This can take a minute the first time.'
          : 'Take a screenshot, then pull down to refresh.'}
      </ThemedText>
      {showFallback ? (
        <View style={styles.fallbackCard}>
          <ThemedText type="small" style={styles.fallbackCopy}>
            {fallbackCopy}
          </ThemedText>
          <Pressable
            style={({ pressed }) => [styles.fallbackBtn, pressed && styles.fallbackBtnPressed]}
            onPress={onPick}
            disabled={picking}
            accessibilityRole="button"
            accessibilityLabel="Pick screenshots manually"
            accessibilityHint="Opens the file picker so you can choose screenshots to import"
          >
            <ThemedText type="label" style={styles.fallbackBtnText}>
              {picking ? 'Importing…' : 'Pick screenshots'}
            </ThemedText>
          </Pressable>
          <Pressable
            onPress={onDismissFallback}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            hitSlop={8}
          >
            <ThemedText type="caption" style={styles.fallbackDismiss}>
              Not now
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** Dismissible per-file failure list (import errors are never silent). */
function ImportFailuresNotice({
  failures,
  onDismiss,
}: {
  failures: NonNullable<ScanState['failures']>;
  onDismiss: () => void;
}) {
  if (failures.length === 0) return null;
  const shown = failures.slice(0, 5);
  const extra = failures.length - shown.length;
  return (
    <View style={styles.failuresCard}>
      <View style={styles.failuresHead}>
        <ThemedText type="label" style={styles.failuresTitle}>
          {failures.length === 1
            ? "1 file couldn't be imported"
            : `${failures.length} files couldn't be imported`}
        </ThemedText>
        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          hitSlop={8}
        >
          <Ionicons name="close" size={20} color={colors.textMuted} />
        </Pressable>
      </View>
      {shown.map((f, i) => (
        <ThemedText key={`${f.fileName}-${i}`} type="small" style={styles.failuresLine}>
          {f.fileName} · {stageLabel(f.stage)}: {f.reason}
        </ThemedText>
      ))}
      {extra > 0 ? (
        <ThemedText type="small" style={styles.failuresLine}>
          +{extra} more
        </ThemedText>
      ) : null}
    </View>
  );
}

const keyExtractor = (item: LibraryListItem) => item.key;

/**
 * Library screen. Real imported screenshots (task 5) when photo access is
 * granted; bundled demo shots in Demo mode and on web.
 */
export default function LibraryScreen() {
  const gate = useGate();
  const params = useLocalSearchParams<{ demo?: string }>();
  const isDemo = Platform.OS === 'web' || params.demo === '1' || gate.route !== 'library';
  const router = useRouter();
  const { shots } = useLibraryShots(isDemo);
  const scan = useScanState();
  const scanning = !isDemo && scan.running;

  // Default to "By category" once something is categorised, else "By date".
  const [chosenMode, setChosenMode] = useState<GroupMode | null>(null);
  const categorised = hasAnyCategory(shots);
  const mode: GroupMode = chosenMode ?? (categorised ? 'category' : 'date');

  const items = useMemo(() => toListItems(groupShots(shots, mode), NUM_COLUMNS), [shots, mode]);

  // FR-2.5 manual fallback: offered when the scan found nothing and the
  // library is empty (e.g. Android without a detectable Screenshots album).
  const [picking, setPicking] = useState(false);
  const showFallback = !isDemo && !scanning && scan.needsFallback === true;
  const fallbackCopy = showFallback
    ? fallbackMessage({
        platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
        albumFound: false,
        assetsFound: 0,
        libraryCount: shots.length,
      })
    : null;

  const handlePick = useCallback(async () => {
    if (picking) return;
    setPicking(true);
    try {
      await pickAndImportScreenshots();
    } finally {
      setPicking(false);
    }
  }, [picking]);

  const handleDismissFallback = useCallback(() => {
    dismissManualFallback();
  }, []);

  const handleDismissFailures = useCallback(() => {
    dismissScanFailures();
  }, []);

  const renderItem: ListRenderItem<LibraryListItem> = ({ item }) => {
    if (item.type === 'header') {
      return (
        <View style={styles.sectionHeader}>
          <ThemedText type="label" style={styles.sectionTitle}>
            {item.title}
          </ThemedText>
          <ThemedText type="caption" style={styles.sectionCount}>
            {item.count}
          </ThemedText>
        </View>
      );
    }
    return (
      <View style={styles.row}>
        {item.shots.map((shot) => (
          <View key={shot.id} style={styles.itemWrap}>
            <ShotCard
              shot={shot}
              onPress={(s) => router.push({ pathname: '/shot/[id]', params: { id: s.id } })}
            />
          </View>
        ))}
        {item.shots.length < NUM_COLUMNS ? <View style={styles.itemWrap} /> : null}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        {scan.failures.length > 0 ? (
          <ImportFailuresNotice failures={scan.failures} onDismiss={handleDismissFailures} />
        ) : null}
        <FlatList
          data={items}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          ListHeaderComponent={
            <ListHeader
              count={shots.length}
              isDemo={isDemo}
              scanning={scanning}
              mode={mode}
              onModeChange={setChosenMode}
              unsortedHint={!categorised}
              onOpenSettings={() => router.push('/settings')}
            />
          }
          ListEmptyComponent={
            <EmptyState
              scanning={scanning}
              showFallback={showFallback}
              fallbackCopy={fallbackCopy}
              picking={picking}
              onPick={() => void handlePick()}
              onDismissFallback={handleDismissFallback}
            />
          }
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={false}
              onRefresh={() => {
                if (!isDemo) void runScanOnce();
              }}
              tintColor={colors.accent}
              colors={[colors.accent]}
            />
          }
          showsVerticalScrollIndicator={false}
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  safeArea: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: GAP,
    paddingBottom: spacing.xxl,
  },
  row: {
    flexDirection: 'row',
    gap: GAP,
    marginBottom: GAP,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  sectionTitle: {
    color: colors.stone,
    letterSpacing: 0.5,
  },
  sectionCount: {
    color: colors.junk,
  },
  modeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  modeChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  modeChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceRaised,
  },
  modeText: {
    color: colors.textMuted,
  },
  modeTextActive: {
    color: colors.accent,
    fontWeight: '600',
  },
  hint: {
    color: colors.junk,
    marginTop: spacing.sm,
  },
  itemWrap: {
    flex: 1,
  },
  itemFirst: {
    // no extra style needed; gap handles spacing
  },
  header: {
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xs,
    marginBottom: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    color: colors.text,
  },
  headerMeta: {
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.xxxl,
    gap: spacing.sm,
  },
  emptyText: {
    color: colors.textMuted,
  },
  emptyMeta: {
    color: colors.junk,
  },
  fallbackCard: {
    alignSelf: 'stretch',
    marginTop: spacing.lg,
    marginHorizontal: spacing.xl,
    padding: spacing.lg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: spacing.md,
    alignItems: 'center',
  },
  fallbackCopy: {
    color: colors.textMuted,
    textAlign: 'center',
  },
  fallbackBtn: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    alignSelf: 'stretch',
    alignItems: 'center',
    minHeight: 48,
  },
  fallbackBtnPressed: {
    backgroundColor: colors.accentDark,
  },
  fallbackBtnText: {
    color: colors.background,
  },
  fallbackDismiss: {
    color: colors.textMuted,
  },
  failuresCard: {
    marginHorizontal: GAP,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: spacing.xs,
  },
  failuresHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  failuresTitle: {
    color: colors.text,
  },
  failuresLine: {
    color: colors.textMuted,
  },
});
