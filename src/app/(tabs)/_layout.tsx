import { Tabs } from 'expo-router';
import { FloatingTabBar } from '@/components/FloatingTabBar';
import { ArchiveIcon, ProfileIcon, SocialIcon } from '@/components/TabIcons';
import { colors, headerOptions } from '@/lib/theme';

const ACCENT = '#00ADEC'; // Farbe der Navigationsleiste in der PWA

// Untere Navigationsleiste: Archiv, Social, Profil (mit Visitenkarte und Statistik).
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        ...headerOptions,
        sceneStyle: { backgroundColor: colors.background },
        tabBarShowLabel: false,
        tabBarActiveTintColor: '#ffffff',
        tabBarInactiveTintColor: 'rgba(255,255,255,0.6)',
        tabBarActiveBackgroundColor: 'rgba(255,255,255,0.18)',
        tabBarStyle: { backgroundColor: ACCENT, borderTopWidth: 0 },
        tabBarItemStyle: { borderRadius: 14, marginHorizontal: 6, marginVertical: 4 },
      }}
    >
      <Tabs.Screen
        name="(archiv)"
        options={{
          title: 'Archiv',
          headerShown: false, // der Archiv-Bereich hat eine eigene Kopfleiste
          tabBarAccessibilityLabel: 'Archiv öffnen',
          tabBarIcon: ({ color }) => <ArchiveIcon color={color} />,
        }}
      />
      <Tabs.Screen
        name="social"
        options={{
          title: 'Social',
          tabBarAccessibilityLabel: 'Social öffnen',
          tabBarIcon: ({ color }) => <SocialIcon color={color} />,
        }}
      />
      <Tabs.Screen
        name="profil"
        options={{
          title: 'Profil',
          tabBarAccessibilityLabel: 'Profil öffnen',
          tabBarIcon: ({ color }) => <ProfileIcon color={color} />,
        }}
      />
    </Tabs>
  );
}
