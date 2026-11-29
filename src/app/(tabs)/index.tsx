import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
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
import { ShotCard } from '@/src/features/library/ShotCard';
import { runScanOnce } from '@/src/features/import';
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
      {unsortedHint && mode === 'category' ? (
        <ThemedText type="caption" style={styles.hint}>
          Turn on Smart sorting (gear icon) to file these into deals, events, places and more.
        </ThemedText>
      ) : null}
    </View>
  );
}

function EmptyState({ scanning }: { scanning: boolean }) {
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
          ListEmptyComponent={<EmptyState scanning={scanning} />}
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
});
