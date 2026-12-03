import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedText } from '@/src/components/ThemedText';
import { Tombstone } from '@/src/components/Tombstone';
import { useLibraryShots } from '@/src/features/library/useLibraryShots';
import type { Shot } from '@/src/features/library/types';
import { useGate } from '@/src/features/privacy/useGate';
import {
  buildSearchIndex,
  searchIndex,
  splitHighlights,
  type FieldMatch,
  type SearchField,
  type SearchHit,
} from '@/src/features/search';
import { colors, labels, radii, spacing } from '@/src/theme/tokens';

const FIELD_LABEL: Record<SearchField, string> = {
  title: 'Title',
  reason: 'Why',
  place: 'Place',
  price: 'Price',
  url: 'Link',
  text: 'Text',
};

function Highlighted({ match }: { match: FieldMatch }) {
  const parts = splitHighlights(match.text, match.ranges);
  return (
    <Text style={styles.matchText} numberOfLines={3}>
      {match.clippedStart ? '…' : ''}
      {parts.map((p, i) => (
        <Text key={i} style={p.match ? styles.mark : undefined}>
          {p.text}
        </Text>
      ))}
      {match.clippedEnd ? '…' : ''}
    </Text>
  );
}

/** Instant fuzzy search across OCR text, titles, reasons and extracted fields (FR-5). */
export default function SearchScreen() {
  const gate = useGate();
  const router = useRouter();
  const isDemo = Platform.OS === 'web' || gate.route !== 'library';
  const { shots } = useLibraryShots(isDemo);
  const [query, setQuery] = useState('');
  const index = useMemo(() => buildSearchIndex(shots), [shots]);
  const hits = useMemo(() => searchIndex(index, query, 50), [index, query]);
  const searching = query.trim().length > 0;

  const renderItem = ({ item }: { item: SearchHit<Shot> }) => {
    const title = item.shot.title ?? item.shot.fileName;
    const shown = item.matches.filter((m) => m.field !== 'title');
    return (
      <Pressable
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        onPress={() => router.push({ pathname: '/shot/[id]', params: { id: item.shot.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${title}. Matched in ${item.matches.map((m) => FIELD_LABEL[m.field]).join(', ')}`}
      >
        <Image
          source={{ uri: item.shot.thumbPath }}
          style={styles.thumb}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
        <View style={styles.body}>
          {item.matches.find((m) => m.field === 'title') ? (
            <Highlighted match={item.matches.find((m) => m.field === 'title') as FieldMatch} />
          ) : (
            <ThemedText type="label" numberOfLines={2}>
              {title}
            </ThemedText>
          )}
          {shown.slice(0, 3).map((m) => (
            <View key={m.field} style={styles.matchRow}>
              <ThemedText type="caption" style={styles.fieldTag}>
                {FIELD_LABEL[m.field]}
              </ThemedText>
              <Highlighted match={m} />
            </View>
          ))}
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <ThemedText type="heading">{labels.search}</ThemedText>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search text, titles, places, prices…"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
            accessibilityLabel="Search your screenshots"
          />
          <ThemedText type="caption" style={styles.muted}>
            {isDemo ? 'Demo · ' : ''}
            {searching
              ? `${hits.length} ${hits.length === 1 ? 'result' : 'results'}`
              : `${shots.length} shots searchable`}
          </ThemedText>
        </View>
        <FlatList
          data={searching ? hits : []}
          keyExtractor={(h) => h.shot.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <View style={styles.empty}>
              <Tombstone size={80} epitaph="search" />
              <ThemedText type="body" style={styles.muted}>
                {searching ? 'Nothing found.' : 'Type to dig something up.'}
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
  header: { padding: spacing.md, gap: spacing.sm },
  input: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 16,
  },
  muted: { color: colors.textMuted },
  list: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  card: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.75 },
  thumb: { width: 80, height: 100, backgroundColor: colors.surface },
  body: { flex: 1, padding: spacing.md, gap: spacing.xs, justifyContent: 'center' },
  matchRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  fieldTag: { color: colors.stone, width: 40 },
  matchText: { flex: 1, color: colors.text, fontSize: 14 },
  mark: { color: colors.accent, fontWeight: '700', backgroundColor: 'rgba(127, 209, 168, 0.15)' },
  empty: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xxl },
});
