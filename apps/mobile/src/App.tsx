import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { enableScreens } from "react-native-screens";
import { useAuth } from "./hooks/useAuth";
import { AccountsScreen } from "./screens/AccountsScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { RecordScreen } from "./screens/RecordScreen";
import { hasSupabaseConfig } from "./supabase";
import { colors } from "./theme";
import type { RootStackParamList } from "./types";
import { WorkspaceProvider } from "./workspace";

enableScreens();

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App() {
  const auth = useAuth();

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        {auth.authLoading ? (
          <View style={styles.boot}>
            <ActivityIndicator color={colors.text} />
          </View>
        ) : auth.session ? (
          <WorkspaceProvider userId={auth.session.user.id} signOut={auth.signOut}>
            <NavigationContainer>
              <Stack.Navigator
                screenOptions={{
                  headerShadowVisible: false,
                  headerStyle: { backgroundColor: colors.bg },
                  headerTintColor: colors.text,
                  contentStyle: { backgroundColor: colors.bg },
                }}
              >
                <Stack.Screen name="Accounts" component={AccountsScreen} options={{ title: "Accounts" }} />
                <Stack.Screen name="Record" component={RecordScreen} options={{ title: "Account" }} />
              </Stack.Navigator>
            </NavigationContainer>
          </WorkspaceProvider>
        ) : (
          <LoginScreen
            email={auth.email}
            password={auth.password}
            loading={auth.loginLoading}
            error={auth.loginError}
            configured={hasSupabaseConfig}
            onEmailChange={auth.setEmail}
            onPasswordChange={auth.setPassword}
            onSubmit={() => void auth.signIn()}
          />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  boot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bg,
  },
});
