import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, View, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/src/components/ThemedText';
import { Tombstone } from '@/src/components/Tombstone';
import { useLibraryShots } from '@/src/features/library/useLibraryShots';
import { useGate } from '@/src/features/privacy/useGate';
import { riseLabel, risingSoon, type RisingItem } from '@/src/features/rules/rising';
import type { Shot } from '@/src/features/library/types';
import { colors, labels, radii, spacing } from '@/src/theme/tokens';

const DAY_FORMAT = (iso: string) => {
  const d = new Date(iso);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  const time = hh === 0 && d.getMinutes() === 0 ? '' : ` · ${hh}:${mm}`;
  return `${d.getDate()} ${months[d.getMonth()]}${time}`;
};

/** "Rising soon": what is about to expire or happen in the next 14 days, soonest first (FR-6). */
export default function RisingSoonScreen() {
  const gate = useGate();
  const router = useRouter();
  const isDemo = Platform.OS === 'web' || gate.route !== 'library';
  const { shots } = useLibraryShots(isDemo);
  const now = useMemo(() => new Date(), [shots]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => risingSoon(shots, now), [shots, now]);

  const renderItem = ({ item }: { item: RisingItem<Shot> }) => {
    const urgent = item.kind === 'expires';
    return (
      <Pressable
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        onPress={() => router.push({ pathname: '/shot/[id]', params: { id: item.shot.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${item.shot.title ?? item.shot.fileName}. ${riseLabel(item, now)}`}
      >
        <Image
          source={{ uri: item.shot.thumbPath }}
          style={styles.thumb}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
        <View style={styles.body}>
          <View style={[styles.pill, urgent ? styles.pillUrgent : styles.pillSoon]}>
            <ThemedText type="caption" style={urgent ? styles.pillUrgentText : styles.pillSoonText}>
              {riseLabel(item, now)}
            </ThemedText>
          </View>
          <ThemedText type="label" numberOfLines={2}>
            {item.shot.title ?? item.shot.fileName}
          </ThemedText>
          {item.shot.reason ? (
            <ThemedText type="caption" style={styles.muted} numberOfLines={2}>
              {item.shot.reason}
            </ThemedText>
          ) : null}
          <ThemedText type="caption" style={styles.when}>
            {DAY_FORMAT(item.at)}
          </ThemedText>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <FlatList
          data={items}
          keyExtractor={(i) => i.shot.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.header}>
              <ThemedText type="heading">{labels.risingSoon}</ThemedText>
              <ThemedText type="caption" style={styles.muted}>
                {isDemo ? 'Demo · ' : ''}
                {items.length === 0
                  ? 'Nothing in the next 14 days'
                  : `${items.length} in the next 14 days, soonest first`}
              </ThemedText>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Tombstone size={80} epitaph="rising soon" />
              <ThemedText type="body" style={styles.muted}>
                All quiet in the graveyard.
              </ThemedText>
              <ThemedText type="small" style={styles.faint}>
                Deals and events with a date show up here once your screenshots are sorted.
              </ThemedText>
            </View>
          }
          showsVerticalScrollIndicator={false}
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  safe: { flex: 1 },
  list: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  header: { paddingVertical: spacing.lg, paddingHorizontal: spacing.xs, gap: spacing.xs },
  muted: { color: colors.textMuted },
  faint: { color: colors.junk, textAlign: 'center', maxWidth: 280 },
  card: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.75 },
  thumb: { width: 96, height: 120, backgroundColor: colors.surface },
  body: { flex: 1, padding: spacing.md, gap: spacing.xs, justifyContent: 'center' },
  pill: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  pillUrgent: { borderColor: colors.warning, backgroundColor: 'rgba(227, 179, 65, 0.12)' },
  pillSoon: { borderColor: colors.accent, backgroundColor: 'rgba(127, 209, 168, 0.12)' },
  pillUrgentText: { color: colors.warning, fontWeight: '600' },
  pillSoonText: { color: colors.accent, fontWeight: '600' },
  when: { color: colors.stone },
  empty: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xxl },
});
