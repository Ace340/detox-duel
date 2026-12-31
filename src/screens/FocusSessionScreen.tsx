import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, Vibration, ScrollView, useWindowDimensions, Alert, Platform } from 'react-native';
import { Button, Card } from '../components/ui';
import { AppPicker } from '../components/AppPicker';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { COLORS, SPACING } from '../constants/theme';
import {
  focusSessions,
  useFocusSessions,
  useSecondsUntil,
  MINIMUM_FOCUSED_MINUTES,
} from '../focusSession';
import { formatSecondsToMMSS } from '../utils/timeFormat';
import { AppBlocker } from '../services/appBlocker';
import { CategoryPicker } from '../components/CategoryPicker';
import type { RootStackParamList } from '../navigation/AppNavigator';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

type Props = NativeStackScreenProps<RootStackParamList, 'FocusSession'>;

async function suggestBatteryWhitelist() {
  if (await AppBlocker.isBatteryOptimizationWhitelisted()) return;
  Alert.alert(
    'Battery Optimization',
    'Your device may kill the blocking service to save battery.\n\n' +
    'We recommend whitelisting Detox Duel from battery optimization for reliable blocking.',
    [
      { text: 'Skip', style: 'cancel' },
      {
        text: 'Optimize',
        onPress: async () => {
          await AppBlocker.requestBatteryOptimizationWhitelist();
        },
      },
    ]
  );
}

export default function FocusSessionScreen({ route, navigation }: Props) {
  const { duration } = route.params;
  const { width: screenWidth } = useWindowDimensions();
  const { ready, active, toCelebrate } = useFocusSessions();
  const remainingSeconds = useSecondsUntil(active?.endsAt);
  const [selectedCategory, setSelectedCategory] = useState<string | undefined>(undefined);
  const [selectedApps, setSelectedApps] = useState<string[]>([]);
  const [starting, setStarting] = useState(false);
  const [celebrated, setCelebrated] = useState(toCelebrate);
  const celebration = toCelebrate ?? celebrated;

  // Responsive sizing for tablets
  const isTablet = screenWidth >= 600;
  const maxCardWidth = isTablet ? 600 : 400;
  const timerFontSize = isTablet ? 96 : 72;
  const completedTimeFontSize = isTablet ? 48 : 36;

  const toggleApp = useCallback((packageName: string) => {
    setSelectedApps(prev =>
      prev.includes(packageName)
        ? prev.filter(pkg => pkg !== packageName)
        : [...prev, packageName]
    );
  }, []);

  const startSession = async () => {
    if (starting) return;
    setStarting(true);
    const result = await focusSessions.start({
      plannedMinutes: duration,
      blockedApps: selectedApps,
      category: selectedCategory,
    });
    setStarting(false);

    if (result.ok) {
      if (selectedApps.length > 0 && Platform.OS === 'android') {
        suggestBatteryWhitelist().catch((error) => {
          console.error('[FocusSessionScreen] Failed to check battery optimization:', error);
        });
      }
      return;
    }

    if (result.reason === 'permissions') {
      const missingParts: string[] = [];
      if (result.missing.overlay) missingParts.push('Display over other apps');
      if (result.missing.accessibility) missingParts.push('Accessibility Service');

      Alert.alert(
        'Permissions Required',
        `To block apps during your focus session, please enable:\n\n` +
        `${missingParts.map(p => `• ${p}`).join('\n')}\n\n` +
        `You'll be guided through the setup.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Set Up Permissions',
            onPress: () => navigation.navigate('AccessibilityGuideScreen'),
          },
        ]
      );
    }
  };

  const goHome = () => navigation.popTo('Tabs');

  // Kept here once shown, so Home doesn't open this screen for it again.
  useEffect(() => {
    if (!toCelebrate) return;
    setCelebrated(toCelebrate);
    Vibration.vibrate([500, 200, 500, 200, 500]);
    focusSessions.acknowledge();
  }, [toCelebrate?.id]);

  const handleFinish = () => {
    if (focusSessions.previewFinish().earnsCredit) {
      focusSessions.finish();
      return;
    }
    Alert.alert(
      'End without credit?',
      `Sessions under ${MINIMUM_FOCUSED_MINUTES} minutes don't count towards your progress.`,
      [
        { text: 'Keep Focusing', style: 'cancel' },
        {
          text: 'End Session',
          style: 'destructive',
          onPress: () => {
            // The session may have reached the minimum while this was open.
            if (focusSessions.finish()?.outcome === 'cancelled') goHome();
          },
        },
      ]
    );
  };

  const handleCancel = async () => {
    goHome();
    await focusSessions.cancel();
  };

  if (!ready) {
    return (
      <View style={styles.container}>
        <LoadingSpinner />
      </View>
    );
  }

  if (celebration) {
    return (
      <View style={styles.container}>
        <Card title="🎉 Session Complete!" subtitle="Great work staying focused" style={[styles.card, { maxWidth: maxCardWidth }]}>
          <Text style={[styles.completedTime, { fontSize: completedTimeFontSize }]}>{celebration.focusedMinutes} minutes</Text>
          <Button title="Done" onPress={goHome} />
        </Card>
      </View>
    );
  }

  // Setup phase: Show category picker + app picker
  if (!active) {
    return (
      <View style={styles.container}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.setupContent}
        >
          <Card
            title="Start Focus Session"
            subtitle={`Duration: ${duration} minutes`}
            style={[styles.card, { maxWidth: maxCardWidth }]}
          >
            <Text style={styles.setupTitle}>What are you focusing on?</Text>
            <CategoryPicker
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
            />
          </Card>

          <Card
            title="Block Distracting Apps"
            subtitle={selectedApps.length > 0 ? `${selectedApps.length} apps selected` : 'Optional — select apps to block'}
            style={[styles.card, { maxWidth: maxCardWidth }]}
          >
            <AppPicker selected={selectedApps} onToggle={toggleApp} />

            {selectedApps.length > 0 && (
              <Text style={styles.permissionHint}>
                🔒 App blocking requires accessibility permissions. You'll be prompted if needed.
              </Text>
            )}
          </Card>

          <View style={[styles.setupButtonContainer, { maxWidth: maxCardWidth }]}>
            <Button
              title="Start Focusing"
              onPress={startSession}
              disabled={starting}
            />
            <Button
              title="Cancel"
              onPress={goHome}
              variant="outline"
            />
          </View>
        </ScrollView>
      </View>
    );
  }

  // Active phase: Show timer
  return (
    <View style={styles.container}>
      <Card title="Focus Mode Active" subtitle={`Session: ${active.plannedMinutes} minutes`} style={[styles.card, { maxWidth: maxCardWidth }]}>
        {active.category && (
          <Text style={styles.categoryLabel}>
            Focus: {active.category}
          </Text>
        )}
        {active.blockedApps.length > 0 && (
          <Text style={styles.blockedAppsLabel}>
            🔒 {active.blockedApps.length} app{active.blockedApps.length !== 1 ? 's' : ''} blocked
          </Text>
        )}
        <Text style={[styles.timer, { fontSize: timerFontSize }]}>{formatSecondsToMMSS(remainingSeconds)}</Text>
        <Text style={styles.progressLabel}>
          Stay focused! You got this 💪
        </Text>
        <View style={styles.buttonContainer}>
          <Button title="Complete Early" onPress={handleFinish} variant="outline" />
          <Button title="Cancel" variant="secondary" onPress={handleCancel} />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  scrollView: {
    flex: 1,
    width: '100%',
  },
  card: {
    width: '100%',
  },
  setupContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  setupTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  setupButtonContainer: {
    width: '100%',
    gap: SPACING.sm,
    marginTop: SPACING.lg,
  },
  timer: {
    color: COLORS.primary,
    fontWeight: 'bold',
    textAlign: 'center',
    marginVertical: SPACING.xl,
  },
  progressLabel: {
    color: COLORS.textSecondary,
    fontSize: 16,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  categoryLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },
  blockedAppsLabel: {
    color: COLORS.success,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: SPACING.xs,
  },
  completedTime: {
    color: COLORS.primary,
    fontWeight: 'bold',
    textAlign: 'center',
    marginVertical: SPACING.xl,
  },
  buttonContainer: {
    gap: SPACING.sm,
  },
  permissionHint: {
    color: COLORS.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginTop: SPACING.md,
    fontStyle: 'italic',
  },
});
