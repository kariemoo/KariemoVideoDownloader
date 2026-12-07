import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Alert, FlatList, Keyboard, SafeAreaView, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import { ShareIntentProvider, useShareIntent } from "expo-share-intent";

const HISTORY_KEY = "@kariemo_download_history";
const COLORS = {
  bg: "#07111F", panel: "#101E30", panel2: "#16283D", line: "#263B53",
  text: "#F4F7FB", muted: "#9DB0C5", accent: "#24D6A1",
  blue: "#56A8FF", danger: "#FF7777"
};

function detectPlatform(raw) {
  const value = (raw || "").toLowerCase();
  if (value.includes("youtube.com") || value.includes("youtu.be")) return "YouTube";
  if (value.includes("tiktok.com")) return "TikTok";
  if (value.includes("instagram.com")) return "Instagram";
  if (value.includes("facebook.com") || value.includes("fb.watch")) return "Facebook";
  if (value.includes("x.com") || value.includes("twitter.com")) return "X";
  if (value.includes("vimeo.com")) return "Vimeo";
  return "رابط مباشر / موقع آخر";
}

function isDirectVideo(url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) &&
      /\.(mp4|m4v|mov|webm|3gp)(?:$|[?#])/i.test(parsed.pathname + parsed.search);
  } catch {
    return false;
  }
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "الحجم غير معروف";
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
}

function Header() {
  return (
    <View style={styles.header}>
      <View style={styles.logo}><Text style={styles.logoText}>K</Text></View>
      <View style={{flex: 1}}>
        <Text style={styles.brand}>KARIEMO</Text>
        <Text style={styles.brandSub}>VIDEO DOWNLOADER</Text>
      </View>
      <View style={styles.livePill}><View style={styles.dot}/><Text style={styles.liveText}>جاهز</Text></View>
    </View>
  );
}

function MainApp() {
  const [url, setUrl] = useState("");
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [videoInfo, setVideoInfo] = useState(null);
  const [history, setHistory] = useState([]);
  const [tab, setTab] = useState("home");
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();

  useEffect(() => {
    AsyncStorage.getItem(HISTORY_KEY).then(value => {
      if (value) setHistory(JSON.parse(value));
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (hasShareIntent && shareIntent) {
      const shared = shareIntent.webUrl || shareIntent.text || "";
      if (shared) {
        const match = String(shared).match(/https?:\/\/\S+/i);
        setUrl(match ? match[0].replace(/[)\]}>,]+$/, "") : String(shared).trim());
        setTab("home");
        setVideoInfo(null);
      }
      resetShareIntent();
    }
  }, [hasShareIntent, shareIntent, resetShareIntent]);

  const platform = useMemo(() => detectPlatform(url), [url]);

  const saveHistory = useCallback(async (item) => {
    const next = [item, ...history].slice(0, 100);
    setHistory(next);
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  }, [history]);

  const pasteLink = async () => {
    const value = await Clipboard.getStringAsync();
    if (value) {
      const match = value.match(/https?:\/\/\S+/i);
      setUrl(match ? match[0].replace(/[)\]}>,]+$/, "") : value.trim());
      setVideoInfo(null);
    } else {
      Alert.alert("الحافظة فارغة", "انسخ رابط الفيديو أولاً.");
    }
  };

  const inspectLink = async () => {
    Keyboard.dismiss();
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean)) {
      Alert.alert("رابط غير صحيح", "الصق رابطاً يبدأ بـ https:// أو http://");
      return;
    }
    setChecking(true);
    setVideoInfo(null);
    const source = detectPlatform(clean);

    if (!isDirectVideo(clean)) {
      setChecking(false);
      setVideoInfo({
        source,
        title: "تم التعرف على المنصة",
        size: null,
        direct: false,
        note: "هذا رابط صفحة وليس رابط ملف فيديو مباشر. المنصة لا تتيح دائماً استخراج ملفات الفيديو أو جوداتها من تطبيق خارجي. استخدم خيار التنزيل الرسمي أو رابط ملف تملك حق تنزيله."
      });
      return;
    }

    try {
      const response = await fetch(clean, { method: "HEAD", redirect: "follow" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const type = response.headers.get("content-type") || "";
      const size = Number(response.headers.get("content-length") || 0);
      if (type && !type.toLowerCase().includes("video") && !type.toLowerCase().includes("octet-stream")) {
        throw new Error("الرابط لا يبدو ملف فيديو مباشر.");
      }
      setVideoInfo({
        source,
        title: clean.split("/").pop().split("?")[0] || "video",
        size,
        direct: true,
        note: "تم العثور على ملف فيديو مباشر. الحجم تقديري حسب بيانات الخادم."
      });
    } catch (error) {
      setVideoInfo({
        source,
        title: "تعذر فحص الملف",
        size: null,
        direct: true,
        note: "الخادم لم يسمح بفحص الحجم (قد يمنع HEAD أو يحتاج تسجيل دخول). جرّب رابط MP4 مباشر متاحاً للعامة."
      });
    } finally {
      setChecking(false);
    }
  };

  const startDownload = async () => {
    if (!videoInfo?.direct || !isDirectVideo(url)) return;
    const fileName = decodeURIComponent((url.split("/").pop() || "kariemo-video.mp4").split("?")[0])
      .replace(/[^a-zA-Z0-9._-]/g, "_");
    const destination = `${FileSystem.documentDirectory}${Date.now()}-${fileName}`;
    setDownloading(true);
    setProgress(0);
    try {
      const task = FileSystem.createDownloadResumable(url, destination, {}, (event) => {
        if (event.totalBytesExpectedToWrite > 0) {
          setProgress(event.totalBytesWritten / event.totalBytesExpectedToWrite);
        }
      });
      const result = await task.downloadAsync();
      if (!result?.uri) throw new Error("لم يتم استلام الملف");
      const item = {
        id: String(Date.now()),
        name: fileName,
        uri: result.uri,
        size: videoInfo.size || 0,
        date: new Date().toISOString()
      };
      await saveHistory(item);
      Alert.alert("اكتمل التحميل", "تم حفظ الفيديو داخل مساحة التطبيق.");
    } catch (error) {
      Alert.alert("فشل التحميل", error?.message || "حدث خطأ أثناء تنزيل الملف.");
    } finally {
      setDownloading(false);
      setProgress(0);
    }
  };

  const shareFile = async (item) => {
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert("غير متاح", "مشاركة الملفات غير مدعومة على هذا الجهاز.");
      return;
    }
    await Sharing.shareAsync(item.uri, { mimeType: "video/mp4", dialogTitle: "مشاركة الفيديو" });
  };

  const clearHistory = () => Alert.alert("مسح السجل", "هل تريد مسح سجل التنزيلات؟", [
    { text: "إلغاء", style: "cancel" },
    { text: "مسح", style: "destructive", onPress: async () => {
      setHistory([]);
      await AsyncStorage.removeItem(HISTORY_KEY);
    }}
  ]);

  return (
    <SafeAreaView style={styles.safe}>
      <ExpoStatusBar style="light"/>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg}/>
      <Header/>
      <View style={styles.tabs}>
        <TouchableOpacity style={[styles.tab, tab === "home" && styles.tabActive]} onPress={() => setTab("home")}>
          <Text style={[styles.tabText, tab === "home" && styles.tabTextActive]}>تحميل فيديو</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tab, tab === "history" && styles.tabActive]} onPress={() => setTab("history")}>
          <Text style={[styles.tabText, tab === "history" && styles.tabTextActive]}>التنزيلات ({history.length})</Text>
        </TouchableOpacity>
      </View>

      {tab === "home" ? (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            <Text style={styles.eyebrow}>حمّل ملفات الفيديو المسموح بها</Text>
            <Text style={styles.heroTitle}>فيديوهاتك،{'\n'}بالحجم والجودة اللي تختارها.</Text>
            <Text style={styles.heroDesc}>شارك الرابط مع التطبيق أو الصقه هنا لمعرفة ما إذا كان ملفاً قابلاً للتنزيل.</Text>
            <View style={styles.platformRow}>
              {["YouTube", "TikTok", "Instagram", "Facebook"].map(p =>
                <View key={p} style={styles.platformChip}><Text style={styles.platformText}>{p}</Text></View>
              )}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>رابط الفيديو</Text>
            <TextInput
              value={url}
              onChangeText={(v) => { setUrl(v); setVideoInfo(null); }}
              placeholder="الصق رابط الفيديو هنا..."
              placeholderTextColor="#71869D"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={styles.input}
              textAlign="left"
            />
            <TouchableOpacity style={styles.pasteButton} onPress={pasteLink}>
              <Text style={styles.pasteText}>لصق من الحافظة</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryButton} onPress={inspectLink} disabled={checking || !url.trim()}>
              {checking ? <ActivityIndicator color="#06151B"/> : <Text style={styles.primaryText}>فحص الرابط والجودة والحجم</Text>}
            </TouchableOpacity>
          </View>

          {videoInfo && (
            <View style={styles.resultCard}>
              <View style={styles.resultTop}>
                <Text style={styles.resultTitle}>نتيجة الفحص</Text>
                <View style={styles.sourcePill}><Text style={styles.sourceText}>{videoInfo.source}</Text></View>
              </View>
              <Text style={styles.videoName}>{videoInfo.title}</Text>
              <View style={styles.infoRow}>
                <View style={styles.infoBox}>
                  <Text style={styles.infoLabel}>الحجم</Text>
                  <Text style={styles.infoValue}>{formatBytes(videoInfo.size)}</Text>
                </View>
                <View style={styles.infoBox}>
                  <Text style={styles.infoLabel}>الجودة</Text>
                  <Text style={styles.infoValue}>{videoInfo.direct ? "حسب الملف الأصلي" : "غير متاحة"}</Text>
                </View>
                <View style={styles.infoBox}>
                  <Text style={styles.infoLabel}>الصيغة</Text>
                  <Text style={styles.infoValue}>{videoInfo.direct ? "MP4 / فيديو" : "غير محددة"}</Text>
                </View>
              </View>
              <Text style={styles.note}>{videoInfo.note}</Text>
              {videoInfo.direct && (
                <TouchableOpacity style={styles.primaryButton} onPress={startDownload} disabled={downloading}>
                  {downloading ? <Text style={styles.primaryText}>جاري التحميل {Math.round(progress * 100)}%</Text> : <Text style={styles.primaryText}>ابدأ التحميل</Text>}
                </TouchableOpacity>
              )}
              {downloading && <View style={styles.progressTrack}><View style={[styles.progressFill, {width: `${Math.max(2, progress * 100)}%`}]}/></View>}
            </View>
          )}

          <View style={styles.notice}>
            <Text style={styles.noticeTitle}>ملاحظة مهمة</Text>
            <Text style={styles.noticeText}>روابط صفحات YouTube وTikTok وInstagram وFacebook لا تكشف دائماً رابط ملف الفيديو المباشر. هذا الإصدار ينزّل روابط ملفات الفيديو المباشرة التي تملك إذن تنزيلها، ولا يتجاوز DRM أو قيود المنصات أو حقوق النشر.</Text>
          </View>
        </ScrollView>
      ) : (
        <View style={styles.historyWrap}>
          <View style={styles.historyHeader}>
            <Text style={styles.sectionTitle}>سجل التنزيلات</Text>
            {history.length > 0 && <TouchableOpacity onPress={clearHistory}><Text style={styles.clearText}>مسح السجل</Text></TouchableOpacity>}
          </View>
          <FlatList
            data={history}
            keyExtractor={item => item.id}
            contentContainerStyle={{paddingBottom: 30}}
            ListEmptyComponent={<View style={styles.empty}><Text style={styles.emptyIcon}>↓</Text><Text style={styles.emptyTitle}>لسه مفيش تنزيلات</Text><Text style={styles.emptyDesc}>الفيديوهات التي تنزّلها ستظهر هنا.</Text></View>}
            renderItem={({item}) => (
              <View style={styles.historyItem}>
                <View style={styles.fileIcon}><Text style={{color: COLORS.accent, fontSize: 22}}>▶</Text></View>
                <View style={{flex: 1}}>
                  <Text numberOfLines={1} style={styles.fileName}>{item.name}</Text>
                  <Text style={styles.fileMeta}>{formatBytes(item.size)} · {new Date(item.date).toLocaleDateString("ar-EG")}</Text>
                </View>
                <TouchableOpacity style={styles.shareButton} onPress={() => shareFile(item)}><Text style={styles.shareText}>مشاركة</Text></TouchableOpacity>
              </View>
            )}
          />
        </View>
      )}
      <View style={styles.footer}><Text style={styles.footerText}>Kariemo Video Downloader · الإصدار التجريبي</Text></View>
    </SafeAreaView>
  );
}

export default function App() {
  return <ShareIntentProvider><MainApp/></ShareIntentProvider>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, gap: 12 },
  logo: { width: 44, height: 44, borderRadius: 15, backgroundColor: COLORS.accent, alignItems: "center", justifyContent: "center" },
  logoText: { color: "#06231D", fontSize: 27, fontWeight: "900" },
  brand: { color: COLORS.text, fontSize: 16, fontWeight: "900", letterSpacing: 1.6 },
  brandSub: { color: COLORS.muted, fontSize: 9, letterSpacing: 2, marginTop: 2 },
  livePill: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: "#245C50", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.accent },
  liveText: { color: COLORS.accent, fontSize: 11, fontWeight: "700" },
  tabs: { flexDirection: "row", marginHorizontal: 20, padding: 4, backgroundColor: COLORS.panel, borderRadius: 14, marginBottom: 10 },
  tab: { flex: 1, paddingVertical: 11, alignItems: "center", borderRadius: 11 },
  tabActive: { backgroundColor: COLORS.panel2 },
  tabText: { color: COLORS.muted, fontWeight: "700", fontSize: 13 },
  tabTextActive: { color: COLORS.accent },
  content: { padding: 20, paddingTop: 10, paddingBottom: 30 },
  hero: { paddingVertical: 15 },
  eyebrow: { color: COLORS.accent, fontSize: 12, fontWeight: "800", marginBottom: 10, textAlign: "right" },
  heroTitle: { color: COLORS.text, fontSize: 29, lineHeight: 39, fontWeight: "900", textAlign: "right" },
  heroDesc: { color: COLORS.muted, fontSize: 13, lineHeight: 22, marginTop: 10, textAlign: "right" },
  platformRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 7, marginTop: 15 },
  platformChip: { borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.panel, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 30 },
  platformText: { color: "#C6D4E3", fontSize: 10, fontWeight: "700" },
  card: { backgroundColor: COLORS.panel, borderWidth: 1, borderColor: COLORS.line, borderRadius: 20, padding: 16, marginTop: 10 },
  label: { color: COLORS.text, fontSize: 13, fontWeight: "800", marginBottom: 10, textAlign: "right" },
  input: { minHeight: 52, backgroundColor: "#081523", borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, color: COLORS.text, paddingHorizontal: 13, fontSize: 13 },
  pasteButton: { alignSelf: "flex-end", paddingVertical: 11, paddingHorizontal: 5 },
  pasteText: { color: COLORS.blue, fontWeight: "700", fontSize: 12 },
  primaryButton: { minHeight: 50, backgroundColor: COLORS.accent, borderRadius: 13, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, marginTop: 5 },
  primaryText: { color: "#05231C", fontSize: 13, fontWeight: "900" },
  resultCard: { backgroundColor: COLORS.panel, borderColor: "#285642", borderWidth: 1, borderRadius: 20, padding: 16, marginTop: 16 },
  resultTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  resultTitle: { color: COLORS.text, fontSize: 15, fontWeight: "900" },
  sourcePill: { backgroundColor: "#1A3A36", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
  sourceText: { color: COLORS.accent, fontSize: 11, fontWeight: "800" },
  videoName: { color: COLORS.text, fontSize: 13, marginTop: 13, textAlign: "right" },
  infoRow: { flexDirection: "row", gap: 8, marginTop: 14 },
  infoBox: { flex: 1, backgroundColor: "#0A1725", borderRadius: 12, padding: 10, minHeight: 65, justifyContent: "center" },
  infoLabel: { color: COLORS.muted, fontSize: 10, textAlign: "center" },
  infoValue: { color: COLORS.text, fontSize: 12, fontWeight: "800", textAlign: "center", marginTop: 5 },
  note: { color: COLORS.muted, fontSize: 12, lineHeight: 20, textAlign: "right", marginTop: 14, marginBottom: 10 },
  progressTrack: { height: 5, backgroundColor: "#24364A", borderRadius: 5, marginTop: 12, overflow: "hidden" },
  progressFill: { height: 5, backgroundColor: COLORS.blue, borderRadius: 5 },
  notice: { backgroundColor: "#102236", borderRadius: 15, borderWidth: 1, borderColor: "#27415B", padding: 14, marginTop: 17 },
  noticeTitle: { color: "#F0C66D", fontSize: 12, fontWeight: "900", textAlign: "right", marginBottom: 6 },
  noticeText: { color: "#B7C7D8", fontSize: 11, lineHeight: 19, textAlign: "right" },
  historyWrap: { flex: 1, paddingHorizontal: 20, paddingTop: 12 },
  historyHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  sectionTitle: { color: COLORS.text, fontSize: 18, fontWeight: "900" },
  clearText: { color: COLORS.danger, fontSize: 12, fontWeight: "700" },
  empty: { alignItems: "center", paddingTop: 80 },
  emptyIcon: { color: COLORS.accent, fontSize: 42, marginBottom: 10 },
  emptyTitle: { color: COLORS.text, fontSize: 16, fontWeight: "800" },
  emptyDesc: { color: COLORS.muted, fontSize: 12, marginTop: 7 },
  historyItem: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.panel, borderRadius: 15, padding: 12, marginBottom: 9, gap: 10 },
  fileIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: "#1A3A36", alignItems: "center", justifyContent: "center" },
  fileName: { color: COLORS.text, fontSize: 12, fontWeight: "800" },
  fileMeta: { color: COLORS.muted, fontSize: 10, marginTop: 5 },
  shareButton: { borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, paddingHorizontal: 11, paddingVertical: 8 },
  shareText: { color: COLORS.blue, fontSize: 11, fontWeight: "800" },
  footer: { borderTopWidth: 1, borderColor: "#172A3D", paddingVertical: 10, alignItems: "center" },
  footerText: { color: "#61778E", fontSize: 9 }
});