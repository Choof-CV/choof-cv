import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppText, Card } from "../../components/index.ts";
import { type Banner, contentApi } from "../../services/content/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { useSession } from "../../state/SessionProvider.tsx";
import { spacing } from "../../theme/tokens.ts";

/**
 * Bannières de l'administration en cours pour le public du compte (§10 « bannières ») ; rien si aucune ou si
 * l'API est injoignable (jamais bloquant).
 */
export function BannerStrip() {
  const { state } = useSession();
  const { language } = useLanguage();
  const token = state.status === "signedIn" ? state.token : null;
  const [banners, setBanners] = useState<Banner[]>([]);

  useEffect(() => {
    if (token === null) return;
    void contentApi.banners(token, language === "ar" ? "ar" : "fr").then((result) => {
      setBanners(result.ok ? result.data.items : []);
    });
  }, [token, language]);

  if (banners.length === 0) return null;
  return (
    <View style={styles.list}>
      {banners.map((banner) => (
        <Card key={banner.id} icon="info" title={banner.title}>
          {banner.body === null ? null : <AppText variant="bodySmall">{banner.body}</AppText>}
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: spacing.sm,
  },
});
