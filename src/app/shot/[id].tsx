import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';

import { ActionBar } from '@/src/components/ActionBar';
import { ThemedText } from '@/src/components/ThemedText';
import { getShotById } from '@/src/db';
import { thumbUri } from '@/src/features/import/thumbnail';
import { DEMO_SHOTS } from '@/src/features/library/demoShots';
import { formatBytes, formatTakenAt } from '@/src/features/library/format';
import { CategoryBadge } from '@/src/features/library/ShotCard';
import type { Shot } from '@/src/features/library/types';
import { colors, radii, spacing } from '@/src/theme/tokens';

function useShot(id: string | undefined): { shot: Shot | null; loading: boolean } {
  const demo = DEMO_SHOTS.find((s) => s.id === id) ?? null;
  const [loaded, setLoaded] = useState<{ id: string | undefined; shot: Shot | null } | null>(null);

  useEffect(() => {
    if (demo || !id) return;
    let active = true;
    getShotById(id)
      .then((row) => {
        if (active)
          setLoaded({ id, shot: row ? { ...row, thumbPath: thumbUri(row.thumbPath) } : null });
      })
      .catch(() => {
        if (active) setLoaded({ id, shot: null });
      });
    return () => {
      active = false;
    };
  }, [id, demo]);

  if (demo) return { shot: demo, loading: false };
  if (!id) return { shot: null, loading: false };
  if (loaded?.id === id) return { shot: loaded.shot, loading: false };
  return { shot: null, loading: true };
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <ThemedText type="caption" style={styles.factLabel}>
        {label}
      </ThemedText>
      <ThemedText type="small">{value}</ThemedText>
    </View>
  );
}

/** Single screenshot: big thumbnail, what we know about it, and its status. */
export default function ShotDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { shot, loading } = useShot(id);
  const [overrideState, setOverrideState] = useState<{
    id: string;
    status: Shot['status'];
  } | null>(null);
  const statusOverride =
    overrideState && overrideState.id === shot?.id ? overrideState.status : null;

  if (!shot) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: 'Screenshot' }} />
        <ThemedText type="body" style={styles.muted}>
          {loading ? 'Digging this one up…' : 'This screenshot has faded away.'}
        </ThemedText>
      </View>
    );
  }

  const title = shot.title ?? shot.fileName;
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Screenshot' }} />
      <View style={styles.imageWrap}>
        <Image
          source={{ uri: shot.thumbPath }}
          style={styles.image}
          resizeMode="contain"
          accessibilityLabel={title}
          accessibilityIgnoresInvertColors
        />
      </View>

      <CategoryBadge category={shot.category} />
      <ThemedText type="heading">{title}</ThemedText>
      {shot.reason ? (
        <ThemedText type="body" style={styles.muted}>
          {shot.reason}
        </ThemedText>
      ) : (
        <ThemedText type="small" style={styles.muted}>
          Not sorted yet. Smart sorting will tell you why this one is worth a second look.
        </ThemedText>
      )}

      {shot.isDuplicate ? (
        <View style={styles.dupNote}>
          <ThemedText type="small" style={styles.dupText}>
            ⧉ Looks like a duplicate of {shot.duplicateOf?.length ?? 1} older screenshot
            {(shot.duplicateOf?.length ?? 1) === 1 ? '' : 's'}.
          </ThemedText>
        </View>
      ) : null}

      <View style={styles.facts}>
        <Fact label="Taken" value={formatTakenAt(shot.takenAt)} />
        <Fact label="Size" value={formatBytes(shot.fileSize)} />
        <Fact
          label="Dimensions"
          value={shot.width > 0 && shot.height > 0 ? `${shot.width} × ${shot.height}` : 'unknown'}
        />
        <Fact
          label="Status"
          value={statusOverride ?? shot.status}
        />
      </View>

      <ActionBar
        key={shot.id}
        shot={shot}
        onStatus={(next) => setOverrideState({ id: shot.id, status: next })}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  muted: { color: colors.textMuted },
  imageWrap: {
    height: 360,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  image: { width: '100%', height: '100%' },
  dupNote: {
    borderWidth: 1,
    borderColor: colors.warning,
    borderRadius: radii.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
  },
  dupText: { color: colors.warning },
  facts: {
    marginTop: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    padding: spacing.md,
    gap: spacing.md,
  },
  fact: { gap: 2 },
  factLabel: { color: colors.junk, textTransform: 'uppercase', letterSpacing: 0.5 },
});
