/**
 * ActionBar (FR-9): one-tap actions for a single shot.
 * Maps deep link · copy redacted text · open link · add to calendar ·
 * mark done · bury. Status changes re-sync notifications when the shot
 * lives in SQLite (demo shots update caller state only).
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';

import { eventStart } from '@/src/features/actions/ics';
import {
  addToCalendar,
  copyText,
  openInMaps,
  openLink,
  setShotStatus,
} from '@/src/features/actions/run';
import type { Shot } from '@/src/features/library/types';
import { colors, radii, spacing, typography } from '@/src/theme/tokens';

interface ActionBarProps {
  shot: Shot;
  /** Called with the new status so the screen can update immediately. */
  onStatus?: (status: Shot['status']) => void;
}

type Feedback = { text: string; tone: 'ok' | 'bad' } | null;

function ActionButton({
  label,
  onPress,
  disabled,
  primary,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.button,
        primary && styles.buttonPrimary,
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
      ]}
    >
      <Text style={[styles.buttonText, primary && styles.buttonTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

export function ActionBar({ shot, onStatus }: ActionBarProps) {
  const [status, setStatus] = useState<Shot['status']>(shot.status);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);

  const say = (text: string, tone: 'ok' | 'bad' = 'ok') => setFeedback({ text, tone });

  const handleStatus = async (next: Shot['status']) => {
    setStatus(next);
    onStatus?.(next);
    if (shot.assetId) await setShotStatus(shot.id, next);
  };

  const handleCalendar = async () => {
    setBusy(true);
    try {
      const outcome = await addToCalendar(shot);
      if (outcome === 'event') say('Added to your calendar.');
      else if (outcome === 'ics') say('Calendar file downloaded.');
      else if (outcome === 'no-date') say('No date on this screenshot to schedule.');
      else if (outcome === 'denied') say('Calendar access denied. Enable it in Settings.');
      else say('Could not add to calendar. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const dated = eventStart(shot) !== null;
  const hasLink = shot.urls.length > 0;

  return (
    <View style={styles.wrap} accessibilityLabel="Actions">
      <View style={styles.row}>
        <ActionButton
          label="Open in Maps"
          onPress={() => {
            void openInMaps(shot);
          }}
        />
        <ActionButton
          label="Copy text"
          onPress={() => {
            void copyText(shot).then((ok) => say(ok ? 'Text copied.' : 'Copy failed.', ok ? 'ok' : 'bad'));
          }}
        />
        <ActionButton
          label="Open link"
          disabled={!hasLink}
          onPress={() => {
            void openLink(shot).then((ok) => {
              if (!ok) say('Nothing to open.', 'bad');
            });
          }}
        />
        <ActionButton
          label="Add to calendar"
          disabled={!dated || busy}
          onPress={() => {
            void handleCalendar();
          }}
        />
      </View>
      <View style={styles.row}>
        {status === 'active' ? (
          <>
            <ActionButton
              label="Mark done"
              primary
              onPress={() => {
                void handleStatus('done');
              }}
            />
            <ActionButton
              label="Bury"
              onPress={() => {
                void handleStatus('buried');
              }}
            />
          </>
        ) : (
          <ActionButton
            label="Reactivate"
            onPress={() => {
              void handleStatus('active');
            }}
          />
        )}
      </View>
      {feedback ? (
        <Text style={feedback.tone === 'ok' ? styles.ok : styles.bad}>{feedback.text}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: {
    flexBasis: '48%',
    flexGrow: 1,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  buttonPrimary: { borderColor: colors.accent },
  buttonPressed: { backgroundColor: colors.surfaceRaised },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: colors.text, ...typography.label },
  buttonTextPrimary: { color: colors.accent },
  ok: { color: colors.success, ...typography.small },
  bad: { color: colors.danger, ...typography.small },
});
