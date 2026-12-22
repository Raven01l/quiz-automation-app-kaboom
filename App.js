import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from './src/AppContext';
import { useTheme } from './src/theme';
import AuthScreen from './src/screens/AuthScreen';
import HomeScreen from './src/screens/HomeScreen';
import SetupScreen from './src/screens/SetupScreen';
import GameScreen from './src/screens/GameScreen';
import ResultScreen from './src/screens/ResultScreen';
import ScoresScreen from './src/screens/ScoresScreen';
import ReviewScreen from './src/screens/ReviewScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import BadgesScreen from './src/screens/BadgesScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import DuelScreen from './src/screens/DuelScreen';
import DuelRoomScreen from './src/screens/DuelRoomScreen';
import ModerationScreen from './src/screens/ModerationScreen';
import SetupNeededScreen from './src/screens/SetupNeededScreen';
import PasswordLinkScreen from './src/screens/PasswordLinkScreen';
import ForcedPasswordScreen from './src/screens/ForcedPasswordScreen';
import LocalDuelScreen from './src/screens/LocalDuelScreen';
import WhatsNewModal from './src/components/WhatsNewModal';

const SCREENS = {
  Home: HomeScreen,
  Setup: SetupScreen,
  Game: GameScreen,
  Result: ResultScreen,
  Scores: ScoresScreen,
  Review: ReviewScreen,
  Library: LibraryScreen,
  Badges: BadgesScreen,
  Profile: ProfileScreen,
  Duel: DuelScreen,
  DuelRoom: DuelRoomScreen,
  LocalDuel: LocalDuelScreen,
  Moderation: ModerationScreen,
};

function ThemedStatusBar() {
  const t = useTheme();
  return <StatusBar style={t.dark ? 'light' : 'dark'} />;
}

function Router() {
  const { loading, user, route, isConfigured, isAdmin, pwLink, mustChangePw, showWhatsNew, closeWhatsNew } = useApp();
  const t = useTheme();
  // Opened from an emailed link (password change, forgot password, sign-in): this screen stays on top while signing in
  if (pwLink) return <PasswordLinkScreen />;
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg }}>
        <ActivityIndicator color={t.accent} size="large" />
      </View>
    );
  }
  if (!isConfigured) return <SetupNeededScreen />;
  if (!user) return <AuthScreen />;
  // Password was reset on Firebase's page to one of the last 5 (or one that breaks the rules)
  if (mustChangePw) return <ForcedPasswordScreen />;
  const Screen = (route.screen === 'Moderation' && !isAdmin ? null : SCREENS[route.screen]) || HomeScreen;
  // key: every navigation starts the screen with fresh state
  return (
    <>
      <Screen key={route.n} />
      <WhatsNewModal visible={showWhatsNew && route.screen !== 'Game' && route.screen !== 'DuelRoom' && route.screen !== 'LocalDuel'} onClose={closeWhatsNew} />
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <ThemedStatusBar />
        <Router />
      </AppProvider>
    </SafeAreaProvider>
  );
}
