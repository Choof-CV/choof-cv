import { Alert, Platform, type AlertButton } from "react-native";
/** Shared confirmation for native screens and the recruiter browser. */
export function showConfirmation(
  title: string,
  message: string | undefined,
  buttons: AlertButton[],
) {
  if (Platform.OS !== "web") {
    Alert.alert(title, message, buttons);
    return;
  }
  const action = buttons.find((button) => button.style !== "cancel");
  if (globalThis.confirm([title, message].filter(Boolean).join("\n\n"))) action?.onPress?.();
}
