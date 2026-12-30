// Adjusts the Android project that `tauri android init` generates.
// Run with: node scripts/patch-android.mjs   (from the repository root, after the init step)
//
// Why this exists: the generated app draws edge to edge and says nothing about the on-screen
// keyboard, so Android slides the whole window up when the keyboard opens and the top bar
// disappears. We want the keyboard to sit on top of the bottom of the page: the window gets
// shorter, the top bar stays, and the page scrolls only as far as the text cursor needs.
//
// It also installs the launcher icons (see installIcons).
//
// The Android project is generated in the build and not stored in the repository, so the
// change is applied here as a small text patch. Each patch refuses to run if the generated
// file does not look as expected, so a changed template fails the build instead of being
// silently ignored.

import { folderBridgeSource, FOLDER_CALLS } from "./android-folder.mjs";
import { cp, mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODE_ATTRIBUTE = 'android:windowSoftInputMode="adjustResize"';

// "adjustResize" asks Android to make the window shorter for the keyboard. On Android 11 and
// newer that request is ignored for edge to edge apps, which is why the activity also pads
// itself (see ACTIVITY_BODY). Older versions honour the request on their own.
// Each step below is skipped when its change is already there, so running the patch twice is safe.
export function patchManifest(text) {
  const anchor = 'android:name=".MainActivity"';
  if (!text.includes(anchor)) throw new Error("AndroidManifest.xml has no MainActivity entry");
  let out = text;
  if (!out.includes("android:windowSoftInputMode")) out = out.replace(anchor, `${anchor}\n            ${MODE_ATTRIBUTE}`);
  return addAffinity(addBackupRules(addAssistant(addShareTargets(addNetwork(addInstaller(out))))));
}

// An empty task affinity (1.0.6): another app cannot put a look-alike screen of its own into
// ScaleNote's place in the list of recent apps ("task hijacking" on older Android versions).
function addAffinity(text) {
  if (text.includes("android:taskAffinity")) return text;
  return text.replace('android:name=".MainActivity"', 'android:name=".MainActivity"\n            android:taskAffinity=""');
}

// What Android itself may copy to the person's Google backup or to a new phone (1.0.6). The keys
// stay here: with them a copy could pretend to be this device. A new phone pairs again. The
// models are gigabytes that can be downloaded again, and with them in it Android makes no backup
// at all (25 MB is the most it takes).
const KEPT_HERE = ["keys/", "ai/", "logs/", "readers/", "sync-device.txt", "sync-peers.txt", "sync-folders.txt", "sync-tailscale.txt", "sync-claimed", "account.txt"];
const excluded = (indent) => KEPT_HERE.map((path) => `${indent}<exclude domain="root" path="${path}" />`).join("\n");
// Android 12 and newer.
export const EXTRACTION_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
${excluded("        ")}
    </cloud-backup>
    <device-transfer>
${excluded("        ")}
    </device-transfer>
</data-extraction-rules>
`;
// Android 11 and older.
export const BACKUP_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
${excluded("    ")}
</full-backup-content>
`;

function addBackupRules(text) {
  if (text.includes("android:dataExtractionRules")) return text;
  if (!/<application\b/.test(text)) throw new Error("AndroidManifest.xml has no application entry");
  return text.replace(/<application\b/, '<application\n        android:dataExtractionRules="@xml/extraction_rules"\n        android:fullBackupContent="@xml/backup_rules"');
}

// ScaleNote in Android's share menu (0.6.6): text and links, pictures, PDFs and markdown, one
// thing or several. The activity is "singleTask" in the Tauri template, so a share reaches the
// app that is already open (onNewIntent) instead of starting a second one; that is checked here.
// What arrives is handled by ShareBridge.kt.
export const SHARE_FILTERS = `<intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
                <data android:mimeType="text/markdown" />
                <data android:mimeType="image/*" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND_MULTIPLE" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="image/*" />
                <data android:mimeType="application/pdf" />
            </intent-filter>`;

function addShareTargets(text) {
  if (text.includes("android.intent.action.SEND")) return text;
  const start = text.indexOf('android:name=".MainActivity"');
  const end = text.indexOf("</activity>", start);
  if (start === -1 || end === -1) throw new Error("AndroidManifest.xml has no closing MainActivity entry");
  const activity = text.slice(text.lastIndexOf("<activity", start), end);
  if (!/android:launchMode="singleTask"/.test(activity)) throw new Error("MainActivity is not singleTask; a share would start a second app");
  return `${text.slice(0, end)}    ${SHARE_FILTERS}\n        ${text.slice(end)}`;
}

// The assistant's engine (1.0.3) runs in a process of its own: a model takes gigabytes, and when
// Android closes something for using too much memory it then closes the engine, not the notes.
// The two "uses-native-library" lines let the engine use the phone's graphics chip.
const ASSISTANT_SERVICE = `<service
            android:name=".AssistantService"
            android:process=":assistant"
            android:exported="false" />
        <uses-native-library android:name="libvndksupport.so" android:required="false" />
        <uses-native-library android:name="libOpenCL.so" android:required="false" />`;

function addAssistant(text) {
  if (text.includes(".AssistantService")) return text;
  if (!text.includes("</application>")) throw new Error("AndroidManifest.xml has no closing application entry");
  return text.replace("</application>", `    ${ASSISTANT_SERVICE}\n    </application>`);
}

// Sync between devices needs three things Android keeps behind permissions. None of them lets
// the app read anything from the network: they let it ask what kind of network it is on, and
// let it receive the short "I am here" notes that other devices send to the whole network
// (Android drops those unless the app holds a "multicast lock", see NetworkBridge).
const NETWORK_PERMISSIONS = [
  "android.permission.ACCESS_NETWORK_STATE",
  "android.permission.ACCESS_WIFI_STATE",
  "android.permission.CHANGE_WIFI_MULTICAST_STATE",
];

function addNetwork(text) {
  let out = text;
  for (const name of NETWORK_PERMISSIONS) {
    if (out.includes(name)) continue;
    if (!out.includes("<application")) throw new Error("AndroidManifest.xml has no application entry");
    out = out.replace("<application", `<uses-permission android:name="${name}" />\n    <application`);
  }
  return out;
}

// Installing an update from inside the app needs the permission Android calls "install unknown
// apps" and a file provider, because the system installer may only read the downloaded file
// through a content address, never through a file path. The provider is our own (its own
// authority and its own folder list), so nothing the Tauri template shares is widened.
const INSTALL_PERMISSION = '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />';
const PROVIDER = `<provider
            android:name=".ApkFileProvider"
            android:authorities="\${applicationId}.apkprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/apk_paths" />
        </provider>`;

function addInstaller(text) {
  let out = text;
  if (!out.includes("REQUEST_INSTALL_PACKAGES")) {
    if (!out.includes("<application")) throw new Error("AndroidManifest.xml has no application entry");
    out = out.replace("<application", `${INSTALL_PERMISSION}\n    <application`);
  }
  if (!out.includes(".apkprovider")) {
    if (!out.includes("</application>")) throw new Error("AndroidManifest.xml has no closing application entry");
    out = out.replace("</application>", `    ${PROVIDER}\n    </application>`);
  }
  return out;
}

// The Tauri template already declares a provider of the class androidx.core.content.FileProvider.
// Android refuses to install an app that declares the same component name twice ("There was a
// problem while parsing the package"), which 0.4.10 did. So ours is its own small subclass with
// its own name.
export function apkFileProviderSource(pkg) {
  return `package ${pkg}

import androidx.core.content.FileProvider

class ApkFileProvider : FileProvider()
`;
}

// ---------- the release build (after 0.7.0) ----------
//
// The APK used to be a debug build: about 164 MB, with Rust code that is not optimised. A release
// build is much smaller and faster, but Android only installs it when it is signed, and only over
// the installed app when it is signed with the same key. The generated build file signs release
// builds with nothing, so a signing setup is added that reads src-tauri/gen/android/keystore.properties
// (written in the build from a GitHub secret; Tauri's documented way, see "Android Code Signing").
// Without that file the release build stays unsigned, and the build step stops (see build.yml).
const GRADLE_IMPORT = "import java.io.FileInputStream";
const SIGNING = `    signingConfigs {
        val keystoreFile = rootProject.file("keystore.properties")
        if (keystoreFile.exists()) {
            val keystore = Properties()
            FileInputStream(keystoreFile).use { keystore.load(it) }
            create("release") {
                keyAlias = keystore["keyAlias"] as String
                keyPassword = keystore["password"] as String
                storeFile = file(keystore["storeFile"] as String)
                storePassword = keystore["password"] as String
            }
        }
    }
`;
const RELEASE_SIGNING = `            signingConfigs.findByName("release")?.let { signingConfig = it }`;

// Google's engine for running a model on the phone (Apache-2.0). The version is pinned; its
// newer Kotlin needs the Kotlin compiler raised as well (see patchRootGradle).
export const LITERTLM = "com.google.ai.edge.litertlm:litertlm-android:0.21.0";
export const KOTLIN = "2.4.0";

export function patchEngineDependency(text) {
  if (text.includes("litertlm-android")) return text;
  if (!/^dependencies \{$/m.test(text)) throw new Error("build.gradle.kts has no dependencies block");
  return text.replace(/^dependencies \{$/m, `dependencies {\n    implementation("${LITERTLM}")`);
}

// The Android plugin brings a Kotlin compiler of its own, and the one the build uses is whatever
// buildSrc has, so the newer version is named there too.
export function patchBuildSrc(text) {
  if (text.includes("kotlin-gradle-plugin")) return patchRootGradle(text);
  const anchor = /^(\s*)implementation\("com\.android\.tools\.build:gradle:[0-9.]+"\)$/m;
  if (!anchor.test(text)) throw new Error("buildSrc has no Android plugin line");
  return text.replace(anchor, (line, indent) => `${line}\n${indent}implementation("org.jetbrains.kotlin:kotlin-gradle-plugin:${KOTLIN}")`);
}

export function patchRootGradle(text) {
  const plugin = /(org\.jetbrains\.kotlin:kotlin-gradle-plugin:)([0-9.]+)/;
  const match = plugin.exec(text);
  if (!match) throw new Error("the root build.gradle.kts has no Kotlin plugin line");
  // Never lowered: a newer template may already be past the version needed here.
  const newer = match[2].localeCompare(KOTLIN, "en", { numeric: true }) >= 0;
  return newer ? text : text.replace(plugin, `$1${KOTLIN}`);
}

export function patchGradle(text) {
  if (text.includes("signingConfigs {")) return text;
  if (!text.includes("import java.util.Properties")) throw new Error("build.gradle.kts does not import Properties");
  if (!text.includes("    buildTypes {")) throw new Error("build.gradle.kts has no buildTypes block");
  const release = '        getByName("release") {';
  if (!text.includes(release)) throw new Error("build.gradle.kts has no release build type");
  return text
    .replace("import java.util.Properties", `import java.util.Properties\n${GRADLE_IMPORT}`)
    .replace("    buildTypes {", `${SIGNING}    buildTypes {`)
    .replace(release, `${release}\n${RELEASE_SIGNING}`);
}

// A release build shrinks the Kotlin code (R8) and may rename or remove what it thinks is unused.
// The page calls our Kotlin objects by name (addJavascriptInterface in MainActivity), which R8
// cannot see, so our own classes and every method the page may call are kept as they are. The
// generated build file reads every *.pro file in the app folder.
export function keepRules(pkg) {
  return `# Written by scripts/patch-android.mjs. See keepRules there for why.
-keep class ${pkg}.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
`;
}

// Only the "updates" folder of the cache can be shared, and nothing else.
export const APK_PATHS_XML = `<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="updates" path="updates/" />
</paths>
`;

// Encrypts small secrets with a key kept in Android's Keystore, which hands out the use of the
// key but never the key itself.
export function secretBoxSource(pkg) {
  return `package ${pkg}

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

object SecretBox {
  private const val NAME = "scalenote-secrets"
  private const val IV = 12

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(NAME, null) as SecretKey?)?.let { return it }
    val maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    maker.init(
      KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .build(),
    )
    return maker.generateKey()
  }

  // The answer is the random start value followed by the encrypted bytes.
  fun seal(plain: ByteArray): ByteArray = try {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    cipher.iv + cipher.doFinal(plain)
  } catch (error: Exception) {
    android.util.Log.w("ScaleNote", "secure storage failed: " + error.javaClass.simpleName)
    ByteArray(0)
  }

  fun open(sealed: ByteArray): ByteArray = try {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV))
    cipher.doFinal(sealed, IV, sealed.size - IV)
  } catch (error: Exception) {
    android.util.Log.w("ScaleNote", "secure storage failed: " + error.javaClass.simpleName)
    ByteArray(0)
  }
}
`;
}

// The activity is replaced as a whole: it is tiny, and a whole file is easier to read and to
// check than a set of text insertions. Only the package line is taken from the generated file.
export function patchActivity(text) {
  const match = /^package\s+([^\s]+)\s*$/m.exec(text);
  if (!match) throw new Error("MainActivity.kt has no package line");
  if (!text.includes("TauriActivity")) throw new Error("MainActivity.kt is not a Tauri activity");
  return `package ${match[1]}

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  // Called from Rust (src/secure.rs). Empty means it could not be done.
  fun scalenoteSeal(data: ByteArray): ByteArray = SecretBox.seal(data)
  fun scalenoteOpen(data: ByteArray): ByteArray = SecretBox.open(data)

${FOLDER_CALLS}
  private val network by lazy { NetworkBridge(this) }
  private val share by lazy { ShareBridge(this) }
  private var assistant: AssistantBridge? = null
  // Made with the activity, not later: Android wants to know early who receives a chosen file.
  private val backup = BackupBridge(this)
  private val folder = FolderBridge(this)

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    shortenForKeyboard()
    // Something shared with ScaleNote, or the "New page" shortcut. Only on a fresh start: after
    // turning the phone the same request would otherwise be handled twice.
    if (savedInstanceState == null) share.receive(intent)
  }

  // The app was already open (singleTask): Android hands the new request here.
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    share.receive(intent)
  }

  // The page may start an update install through this object. See ApkInstaller.kt.
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(ApkInstaller(this, webView), "ScaleNoteInstaller")
    webView.addJavascriptInterface(network, "ScaleNoteNetwork")
    webView.addJavascriptInterface(share, "ScaleNoteShare")
    backup.webView = webView
    webView.addJavascriptInterface(backup, "ScaleNoteBackup")
    folder.webView = webView
    webView.addJavascriptInterface(folder, "ScaleNoteFolder")
    // Does nothing until the person switches the assistant on and asks something.
    assistant = AssistantBridge(this, webView).also { webView.addJavascriptInterface(it, "ScaleNoteAssistant") }
  }

  // Devices find each other while the app is on screen. The multicast lock is held only then,
  // because it keeps the Wi-Fi radio awake and costs battery.
  override fun onResume() {
    super.onResume()
    network.holdMulticast()
  }

  override fun onDestroy() {
    assistant?.off()
    super.onDestroy()
  }

  override fun onPause() {
    network.releaseMulticast()
    super.onPause()
  }

  // On Android 11 and newer an edge to edge window is not made shorter by the keyboard, so the
  // keyboard height is added as padding at the bottom of the content. The page then ends where
  // the keyboard starts. The insets are passed on unchanged, so nothing else is affected.
  private fun shortenForKeyboard() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      view.setPadding(view.paddingLeft, view.paddingTop, view.paddingRight, keyboard)
      insets
    }
  }
}
`;
}

// The native part of sync on Android. Two jobs:
//  1. Hold the multicast lock while the app is open. Without it Android's Wi-Fi chip throws away
//     multicast packets to save power, so this phone would never hear other devices announce.
//  2. Say whether the connection is Wi-Fi or wired, for "sync on Wi-Fi only". The page can ask;
//     it gets one yes or no, never any address or name of the network.
export function networkBridgeSource(pkg) {
  return `package ${pkg}

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.webkit.JavascriptInterface

class NetworkBridge(context: Context) {
  private val app = context.applicationContext
  private var lock: WifiManager.MulticastLock? = null

  fun holdMulticast() {
    try {
      if (lock == null) {
        val wifi = app.getSystemService(Context.WIFI_SERVICE) as WifiManager
        lock = wifi.createMulticastLock("scalenote-sync").also { it.setReferenceCounted(false) }
      }
      lock?.acquire()
    } catch (error: Exception) {
      android.util.Log.w("ScaleNote", "could not hold the multicast lock", error)
    }
  }

  fun releaseMulticast() {
    try {
      if (lock?.isHeld == true) lock?.release()
    } catch (error: Exception) {
      android.util.Log.w("ScaleNote", "could not release the multicast lock", error)
    }
  }

  // True on Wi-Fi or a wired connection. If Android cannot say, the answer is true, so a guess
  // never blocks a sync.
  @JavascriptInterface
  fun isWifi(): Boolean {
    return try {
      val manager = app.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val capabilities = manager.getNetworkCapabilities(manager.activeNetwork) ?: return true
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    } catch (error: Exception) {
      true
    }
  }
}
`;
}

// The native part of Android's share menu and the "New page" home-screen shortcut (0.6.6).
//  - Text (and a link, which arrives as text) is kept as it is, at most 1 MB, with the subject.
//  - Files (pictures, PDFs, markdown) are copied by the app into its own cache folder
//    "scalenote-shared", at most 20 at once and 64 MB each, under a random name; the page passes
//    their place on, and Rust only takes files from that folder (src-tauri/src/capture.rs),
//    checks what they really are, and removes the copy once added or dismissed. Copies older than
//    a day are removed at the next start.
//  - The page asks for what came with take(): a JSON list. Nothing from the share is ever put
//    into the page as code: it is all JSON text, read with JSON.parse.
//  - The "New page" shortcut (long-press the app icon) is added once the page gives its label,
//    so the word comes from the app's language file.
export function shareBridgeSource(pkg) {
  return `package ${pkg}

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.webkit.JavascriptInterface
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

class ShareBridge(private val activity: Activity) {
  private val pending = mutableListOf<JSONObject>()
  private val maxFileBytes = 64L * 1024 * 1024
  private val maxFiles = 20
  private val maxTextChars = 1_000_000
  private val folder: File by lazy { File(activity.cacheDir, "scalenote-shared").also { it.mkdirs() } }

  init {
    Thread { removeOldCopies() }.start()
  }

  fun receive(intent: Intent?) {
    if (intent == null) return
    try {
      when (intent.action) {
        NEW_PAGE -> add(JSONObject().put("kind", "newPage"))
        Intent.ACTION_SEND -> {
          val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
          val subject = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString()
          val stream = streamOf(intent)
          if (stream != null) copyLater(listOf(stream))
          else if (!text.isNullOrBlank() && text.length <= maxTextChars) {
            add(JSONObject().put("kind", "text").put("text", text).put("subject", subject?.take(500) ?: JSONObject.NULL))
          }
        }
        Intent.ACTION_SEND_MULTIPLE -> copyLater(streamsOf(intent).take(maxFiles))
      }
    } catch (error: Exception) {
      android.util.Log.w("ScaleNote", "a shared item could not be read", error)
    }
    // Handled once: the same request is not read again later.
    intent.action = null
  }

  @Suppress("DEPRECATION")
  private fun streamOf(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableExtra(Intent.EXTRA_STREAM)

  @Suppress("DEPRECATION")
  private fun streamsOf(intent: Intent): List<Uri> =
    (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)) ?: emptyList()

  // Copying can take a moment for a big PDF, so it is not done on the screen's own thread.
  private fun copyLater(uris: List<Uri>) {
    Thread {
      for (uri in uris) {
        try {
          copy(uri)?.let { add(it) }
        } catch (error: Exception) {
          android.util.Log.w("ScaleNote", "a shared file could not be copied", error)
        }
      }
    }.start()
  }

  private fun copy(uri: Uri): JSONObject? {
    if (uri.scheme != "content" && uri.scheme != "file") return null
    val source = notOurs(uri) ?: return null
    val name = cleanName(displayName(uri))
    val target = File(folder, UUID.randomUUID().toString() + "-" + name)
    val temporary = File(folder, target.name + ".part")
    var total = 0L
    activity.contentResolver.openInputStream(source)?.use { input ->
      temporary.outputStream().use { output ->
        val buffer = ByteArray(64 * 1024)
        while (true) {
          val read = input.read(buffer)
          if (read < 0) break
          total += read
          if (total > maxFileBytes) {
            temporary.delete()
            return null
          }
          output.write(buffer, 0, read)
        }
      }
    } ?: return null
    if (!temporary.renameTo(target)) {
      temporary.delete()
      return null
    }
    return JSONObject().put("kind", "file").put("path", target.absolutePath).put("name", name)
  }

  // Another app could "share" the address of a file that only ScaleNote can read, such as its keys,
  // to have it copied into the notes. A file address is followed to the real file first, so a link
  // to one of ours does not help either.
  private fun notOurs(uri: Uri): Uri? {
    if (uri.scheme == "content") {
      val host = uri.authority?.substringAfterLast('@') ?: return null
      return if (host.startsWith(activity.packageName)) null else uri
    }
    val real = File(uri.path ?: return null).canonicalFile
    val own = listOfNotNull(activity.applicationInfo.dataDir, activity.dataDirPath()).map { File(it).canonicalPath + File.separator }
    return if (own.any { real.path.startsWith(it) } || real.path.contains("/" + activity.packageName + "/")) null else Uri.fromFile(real)
  }

  // The same folder has two names on Android (/data/data and /data/user/0).
  private fun Activity.dataDirPath(): String? = filesDir.parent

  private fun displayName(uri: Uri): String {
    try {
      activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) return cursor.getString(0) ?: "file"
      }
    } catch (error: Exception) {
      android.util.Log.w("ScaleNote", "a shared file has no name", error)
    }
    return uri.lastPathSegment ?: "file"
  }

  // Letters, digits and a few signs only, at most 100 characters: the name is only a hint.
  private fun cleanName(name: String): String {
    val kept = name.substringAfterLast('/').filter { it.isLetterOrDigit() || it in "._- ()" }.trim().take(100)
    return if (kept.isEmpty() || kept.startsWith(".")) "file" else kept
  }

  private fun add(item: JSONObject) {
    synchronized(pending) {
      if (pending.size < 100) pending.add(item)
    }
  }

  private fun removeOldCopies() {
    val dayAgo = System.currentTimeMillis() - 24L * 60 * 60 * 1000
    folder.listFiles()?.filter { it.lastModified() < dayAgo }?.forEach { it.delete() }
  }

  // What has arrived since the page last asked, as JSON text.
  @JavascriptInterface
  fun take(): String = synchronized(pending) {
    val list = JSONArray()
    pending.forEach { list.put(it) }
    pending.clear()
    list.toString()
  }

  // Adds (or renames) the "New page" shortcut on the app icon. The label comes from the page.
  @JavascriptInterface
  fun offerShortcut(label: String) {
    val clean = label.filter { !it.isISOControl() }.trim().take(25)
    if (clean.isEmpty()) return
    activity.runOnUiThread {
      try {
        val intent = Intent(activity, activity.javaClass).setAction(NEW_PAGE)
        val shortcut = ShortcutInfoCompat.Builder(activity, "new-page")
          .setShortLabel(clean)
          .setIcon(IconCompat.createWithResource(activity, R.mipmap.ic_launcher))
          .setIntent(intent)
          .build()
        ShortcutManagerCompat.pushDynamicShortcut(activity, shortcut)
      } catch (error: Exception) {
        android.util.Log.w("ScaleNote", "the New page shortcut could not be added", error)
      }
    }
  }

  companion object {
    const val NEW_PAGE = "org.scalenote.NEW_PAGE"
  }
}
`;
}

// The native part of "install the update from inside the app". It is written as a separate file
// next to MainActivity.kt. Plain steps, each with a reason:
//  1. The address is checked again here, because the page could in theory be tampered with.
//  2. If Android has not yet been told this app may install apps, the settings screen for that
//     is opened and nothing is downloaded.
//  3. The file is downloaded to the cache with a size limit and timeouts, into a temporary
//     name that is renamed only when complete, and must start with "PK" (an .apk is a zip).
//  4. Android's installer is opened on it. The user still has to confirm there.
export function apkInstallerSource(pkg) {
  return `package ${pkg}

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

class ApkInstaller(private val context: Context, private val webView: WebView) {
  private val prefix = "https://github.com/catman-hugo/scalenote-app/releases/download/"
  private val maxBytes = 200L * 1024 * 1024
  @Volatile private var busy = false

  @JavascriptInterface
  fun install(address: String) {
    if (!isAllowed(address)) {
      report("error")
      return
    }
    // Before Android 8 there is no such switch: the installer itself asks.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
      openPermissionScreen()
      report("needs-permission")
      return
    }
    if (busy) return
    busy = true
    report("downloading")
    Thread {
      try {
        val file = download(address)
        if (!isGenuine(file)) {
          file.delete()
          report("untrusted")
          return@Thread
        }
        report("installing")
        webView.post { openInstaller(file) }
      } catch (error: Exception) {
        android.util.Log.w("ScaleNote", "update install failed", error)
        report("error")
      } finally {
        busy = false
      }
    }.start()
  }

  private fun isAllowed(address: String): Boolean =
    address.length < 400 && address.startsWith(prefix) && address.endsWith(".apk") &&
      !address.contains("..") && address.none { it.isWhitespace() || it == '"' || it == '\\'' || it == '\\\\' || it == '?' || it == '#' }

  // The file must be ScaleNote, signed with the same key as the app that is running, and not older.
  // Android's installer checks the key as well; this says it earlier and in plain words. When
  // Android cannot read the file's details here, its installer is left to judge.
  private fun isGenuine(file: File): Boolean {
    val packages = context.packageManager
    val theirs = packages.getPackageArchiveInfo(file.path, signatureFlag()) ?: return true
    val ours = packages.getPackageInfo(context.packageName, signatureFlag())
    if (theirs.packageName != context.packageName) return false
    if (PackageInfoCompat.getLongVersionCode(theirs) < PackageInfoCompat.getLongVersionCode(ours)) return false
    val (theirKeys, ourKeys) = Pair(signers(theirs), signers(ours))
    return theirKeys.isEmpty() || ourKeys.isEmpty() || theirKeys == ourKeys
  }

  @Suppress("DEPRECATION")
  private fun signatureFlag(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

  @Suppress("DEPRECATION")
  private fun signers(info: PackageInfo): Set<Signature> {
    val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.signingInfo?.apkContentsSigners else info.signatures
    return list?.toSet() ?: emptySet()
  }

  private fun openPermissionScreen() {
    val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(intent)
    } catch (error: ActivityNotFoundException) {
      android.util.Log.w("ScaleNote", "no settings screen for installing apps", error)
    }
  }

  // GitHub answers a release download with a redirect to its file store. HttpURLConnection
  // follows a redirect only when it stays on https, which is exactly what is wanted here.
  private fun download(address: String): File {
    val folder = File(context.cacheDir, "updates")
    folder.mkdirs()
    folder.listFiles()?.forEach { it.delete() }
    val temporary = File(folder, "update.part")
    val target = File(folder, "ScaleNote-update.apk")
    val connection = URL(address).openConnection() as HttpURLConnection
    connection.connectTimeout = 15000
    connection.readTimeout = 30000
    connection.instanceFollowRedirects = true
    try {
      if (connection.responseCode != 200) throw IllegalStateException("download answered " + connection.responseCode)
      if (connection.contentLengthLong > maxBytes) throw IllegalStateException("file too large")
      var total = 0L
      val length = connection.contentLengthLong
      var lastReport = 0L
      connection.inputStream.use { input ->
        temporary.outputStream().use { output ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            total += read
            if (total > maxBytes) throw IllegalStateException("file too large")
            output.write(buffer, 0, read)
            // At most four reports a second, so the page is not flooded.
            val now = System.currentTimeMillis()
            if (now - lastReport >= 250) {
              lastReport = now
              reportProgress(total, length)
            }
          }
        }
      }
      reportProgress(total, length)
    } finally {
      connection.disconnect()
    }
    val head = temporary.inputStream().use { stream -> ByteArray(2).also { stream.read(it) } }
    if (head[0] != 'P'.code.toByte() || head[1] != 'K'.code.toByte()) {
      temporary.delete()
      throw IllegalStateException("not an apk")
    }
    if (!temporary.renameTo(target)) throw IllegalStateException("could not rename the download")
    return target
  }

  private fun openInstaller(file: File) {
    try {
      val uri = FileProvider.getUriForFile(context, context.packageName + ".apkprovider", file)
      val intent = Intent(Intent.ACTION_VIEW)
      intent.setDataAndType(uri, "application/vnd.android.package-archive")
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    } catch (error: Exception) {
      android.util.Log.w("ScaleNote", "could not open the installer", error)
      report("error")
    }
  }

  // Two plain numbers (bytes so far, bytes in all or -1 when the server did not say). Both are
  // Long values made here, never text from the network, so nothing can be injected into the page.
  private fun reportProgress(done: Long, length: Long) {
    webView.post {
      webView.evaluateJavascript("window.__scalenoteInstallProgress && window.__scalenoteInstallProgress(" + done + "," + length + ")", null)
    }
  }

  // The status word is one of five fixed words, never text from the network.
  private fun report(status: String) {
    webView.post {
      webView.evaluateJavascript("window.__scalenoteInstallStatus && window.__scalenoteInstallStatus('" + status + "')", null)
    }
  }
}
`;
}

// A backup the person keeps outside the app (1.0.6). The notes are in the app's private storage,
// which Android empties when the app is removed. Rust makes and reads the .zip in the app's cache
// (core/src/backupzip.rs); this copies it to and from the place chosen on Android's own screen,
// so the app needs no permission for the person's files.
export function backupBridgeSource(pkg) {
  return `package ${pkg}

import android.net.Uri
import android.provider.DocumentsContract
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import java.io.File
import java.io.InputStream
import java.security.MessageDigest

class BackupBridge(private val activity: MainActivity) {
  var webView: WebView? = null
  private val folder: File get() = File(activity.cacheDir, "backup")
  private val maxBytes = 16L * 1024 * 1024 * 1024

  private val saver = activity.registerForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
    if (uri == null) {
      File(folder, "save.zip").delete()
      report("cancelled")
    } else work { save(uri) }
  }
  private val opener = activity.registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
    if (uri == null) report("cancelled") else work { open(uri) }
  }

  // Asks where to keep the backup that Rust just made.
  @JavascriptInterface
  fun save(name: String) {
    val clean = name.filter { it.isLetterOrDigit() || it in "-_ ." }.take(60).ifBlank { "ScaleNote" }
    launch { saver.launch(clean + ".zip") }
  }

  // Asks which backup to put back. Some file apps do not know .zip by its type.
  @JavascriptInterface
  fun open() {
    launch { opener.launch(arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream")) }
  }

  private fun launch(start: () -> Unit) {
    activity.runOnUiThread {
      try {
        start()
      } catch (error: Exception) {
        android.util.Log.w("ScaleNote", "no screen to choose a file", error)
        report("error")
      }
    }
  }

  private fun work(job: () -> String) {
    Thread {
      val result = try {
        job()
      } catch (error: Exception) {
        android.util.Log.w("ScaleNote", "a backup could not be copied", error)
        "error"
      }
      report(result)
    }.start()
  }

  private fun save(uri: Uri): String {
    val source = File(folder, "save.zip")
    val resolver = activity.contentResolver
    try {
      if (!source.isFile) return "error"
      val written = resolver.openOutputStream(uri, "wt")?.use { output -> source.inputStream().use { digest(it, output) } }
      // Read back: a backup that is not whole is worse than none, because it is trusted.
      val kept = resolver.openInputStream(uri)?.use { digest(it, null) }
      if (written != null && kept != null && written.contentEquals(kept)) return "saved"
      try {
        DocumentsContract.deleteDocument(resolver, uri)
      } catch (error: Exception) {
        android.util.Log.w("ScaleNote", "the broken backup could not be removed", error)
      }
      return "error"
    } finally {
      source.delete()
    }
  }

  private fun open(uri: Uri): String {
    folder.mkdirs()
    val target = File(folder, "open.zip")
    val copied = activity.contentResolver.openInputStream(uri)?.use { input -> target.outputStream().use { digest(input, it) } }
    if (copied == null) {
      target.delete()
      return "error"
    }
    return "opened"
  }

  // Copies (when there is somewhere to copy to) and gives the fingerprint of what went by.
  private fun digest(input: InputStream, output: java.io.OutputStream?): ByteArray {
    val sha = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(256 * 1024)
    var total = 0L
    while (true) {
      val read = input.read(buffer)
      if (read < 0) break
      total += read
      if (total > maxBytes) throw IllegalStateException("too large")
      sha.update(buffer, 0, read)
      output?.write(buffer, 0, read)
    }
    output?.flush()
    return sha.digest()
  }

  // The word is one of five fixed words, never text from a file.
  private fun report(status: String) {
    val view = webView ?: return
    view.post { view.evaluateJavascript("window.__scalenoteBackup && window.__scalenoteBackup('" + status + "')", null) }
  }
}
`;
}

// Android can end the web view's own process, for example when memory runs out. If the app says
// nothing to that, Android closes it as a crash. Starting again puts the person back in their
// notes; what was typed was saved under a second after the last key. It is called from the line
// that .cargo/config.toml puts into the generated RustWebViewClient.
export function rendererGuardSource(pkg) {
  return `package ${pkg}

import android.content.Context
import android.content.Intent

object RendererGuard {
  fun restart(context: Context): Boolean {
    val app = context.applicationContext
    val notes = app.getSharedPreferences("scalenote-guard", Context.MODE_PRIVATE)
    val now = System.currentTimeMillis()
    // Twice within a minute: starting again does not help, so Android may close the app.
    if (now - notes.getLong("restarted", 0) in 0..60_000) return false
    notes.edit().putLong("restarted", now).commit()
    android.util.Log.w("ScaleNote", "the web view ended; starting again")
    val launch = app.packageManager.getLaunchIntentForPackage(app.packageName)?.component ?: return false
    try {
      app.startActivity(Intent.makeRestartActivityTask(launch))
    } catch (error: Exception) {
      // Not on screen: the next time the app is opened it starts fresh.
      android.util.Log.w("ScaleNote", "could not start again", error)
    }
    Runtime.getRuntime().exit(0)
    return true
  }
}
`;
}

// The assistant on a phone: the page's side of it. It only passes a question to the engine's
// process and the answer back; the engine's own code is never loaded in this process.
export function assistantBridgeSource(pkg) {
  return `package ${pkg}

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class AssistantBridge(context: Context, private val webView: WebView) {
  private val app = context.applicationContext
  private val main = Handler(Looper.getMainLooper())
  private var engine: Messenger? = null
  private var bound = false
  private var waiting: Bundle? = null
  private var asking = false

  private val answers = Messenger(Handler(Looper.getMainLooper()) { message ->
    val text = message.data.getString("text") ?: ""
    when (message.what) {
      AssistantService.PIECE -> tell("piece", text)
      AssistantService.DONE -> finish("done", "")
      AssistantService.FAILED -> finish("failed", text)
    }
    true
  })

  private val connection = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName, binder: IBinder) {
      engine = Messenger(binder)
      waiting?.let { send(it) }
      waiting = null
    }

    // The engine's process ended: Android needed the memory, or the model would not load.
    override fun onServiceDisconnected(name: ComponentName) {
      unbind()
      if (asking) finish("failed", "ai_memory")
    }
  }

  // The question as JSON. Only a model file inside this app's own folder is accepted.
  @JavascriptInterface
  fun ask(json: String) {
    main.post {
      try {
        // Room for two pictures, made small by the page before they are sent.
        if (json.length > 8_000_000) return@post finish("failed", "ai_too_long")
        val request = JSONObject(json)
        val model = File(request.getString("path")).canonicalFile
        val own = File(app.applicationInfo.dataDir).canonicalPath + File.separator
        if (!model.path.startsWith(own) || !model.name.endsWith(".litertlm") || !model.isFile) {
          return@post finish("failed", "ai_bad_request")
        }
        val pictures = keep(request.optJSONArray("pictures"))
        asking = true
        val data = Bundle()
        data.putStringArrayList("pictures", pictures)
        data.putString("path", model.path)
        data.putBoolean("gpu", request.optBoolean("gpu"))
        data.putString("messages", request.getJSONArray("messages").toString())
        if (engine != null) send(data) else {
          waiting = data
          if (!bound) bound = app.bindService(Intent(app, AssistantService::class.java), connection, Context.BIND_AUTO_CREATE)
          if (!bound) finish("failed", "ai_engine")
        }
      } catch (error: Exception) {
        android.util.Log.w("ScaleNote", "the question could not be passed on", error)
        finish("failed", "ai_engine")
      }
    }
  }

  // A message to another process holds about a megabyte, so pictures travel as files in the
  // app's cache: the last question's only, replaced each time and removed when switched off.
  private fun keep(list: JSONArray?): ArrayList<String> {
    val folder = File(app.cacheDir, "assistant")
    folder.deleteRecursively()
    val paths = ArrayList<String>()
    if (list == null) return paths
    folder.mkdirs()
    for (index in 0 until minOf(list.length(), 2)) {
      val address = list.getString(index)
      if (!address.startsWith("data:image/")) continue
      val file = File(folder, "picture-" + index)
      file.writeBytes(Base64.decode(address.substringAfter(","), Base64.DEFAULT))
      paths.add(file.path)
    }
    return paths
  }

  @JavascriptInterface
  fun cancel() {
    main.post { tellEngine(AssistantService.CANCEL) }
  }

  // Switched off: the model leaves memory and the engine's process ends.
  @JavascriptInterface
  fun off() {
    main.post {
      tellEngine(AssistantService.OFF)
      unbind()
      File(app.cacheDir, "assistant").deleteRecursively()
      if (asking) finish("failed", "ai_stopped")
    }
  }

  private fun send(data: Bundle) {
    val message = Message.obtain(null, AssistantService.ASK)
    message.data = data
    message.replyTo = answers
    try {
      engine?.send(message)
    } catch (error: Exception) {
      finish("failed", "ai_engine")
    }
  }

  private fun tellEngine(what: Int) {
    try {
      engine?.send(Message.obtain(null, what))
    } catch (error: Exception) {
      android.util.Log.w("ScaleNote", "the engine did not hear", error)
    }
  }

  private fun unbind() {
    if (bound) {
      try {
        app.unbindService(connection)
      } catch (error: Exception) {
        android.util.Log.w("ScaleNote", "the engine was already gone", error)
      }
    }
    bound = false
    engine = null
    waiting = null
  }

  private fun finish(kind: String, text: String) {
    asking = false
    tell(kind, text)
  }

  // The kind is one of three fixed words; the text is quoted, so it is data and never code.
  private fun tell(kind: String, text: String) {
    val call = "window.__scalenoteAssistant && window.__scalenoteAssistant('" + kind + "'," + JSONObject.quote(text) + ")"
    webView.post { webView.evaluateJavascript(call, null) }
  }
}
`;
}

// The engine's process. It holds one model, answers one question at a time, and ends itself when
// it has not been used for a while or Android runs short of memory: ending the process is the
// sure way to give a model's memory back.
export function assistantServiceSource(pkg) {
  return `package ${pkg}

import android.app.Service
import android.content.ComponentCallbacks2
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.MessageCallback
import org.json.JSONArray
import java.io.File
import java.util.concurrent.Executors
import com.google.ai.edge.litertlm.Message as Said

class AssistantService : Service() {
  private val worker = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private var engine: Engine? = null
  private var loaded = ""
  private var loadedEyes = false
  @Volatile private var conversation: Conversation? = null
  @Volatile private var busy = false
  private val idle = Runnable { if (!busy) end() }

  private val questions = Messenger(Handler(Looper.getMainLooper()) { message ->
    when (message.what) {
      ASK -> ask(message.data, message.replyTo)
      CANCEL -> cancel()
      OFF -> end()
    }
    true
  })

  override fun onBind(intent: Intent): IBinder = questions.binder

  override fun onUnbind(intent: Intent): Boolean {
    end()
    return false
  }

  override fun onTrimMemory(level: Int) {
    super.onTrimMemory(level)
    if (!busy && level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) end()
  }

  private fun end() {
    // This process holds nothing but the engine, so ending it loses nothing.
    android.os.Process.killProcess(android.os.Process.myPid())
  }

  private fun cancel() {
    try {
      conversation?.cancelProcess()
    } catch (error: Exception) {
      android.util.Log.w("ScaleNote", "the answer could not be stopped", error)
    }
  }

  private fun ask(data: Bundle, reply: Messenger?) {
    if (reply == null) return
    if (busy) return send(reply, FAILED, "ai_busy")
    busy = true
    main.removeCallbacks(idle)
    worker.execute {
      try {
        answer(data, reply)
      } catch (error: Throwable) {
        // The error only: never the question or a page.
        android.util.Log.w("ScaleNote", "the engine failed: " + error.javaClass.simpleName)
        finish(reply, FAILED, "ai_engine")
      }
    }
  }

  private fun answer(data: Bundle, reply: Messenger) {
    val path = data.getString("path") ?: return finish(reply, FAILED, "ai_bad_request")
    val pictures = data.getStringArrayList("pictures") ?: arrayListOf<String>()
    load(path, data.getBoolean("gpu"), pictures.isNotEmpty())
    // The messages are: the instructions, the earlier turns, and the question last.
    val messages = JSONArray(data.getString("messages"))
    val text = { i: Int -> messages.getJSONObject(i).getString("text") }
    val earlier = (1 until messages.length() - 1).map { i ->
      if (messages.getJSONObject(i).getString("role") == "user") Said.user(text(i)) else Said.model(text(i))
    }
    conversation?.close()
    val talk = engine!!.createConversation(
      ConversationConfig(systemInstruction = Contents.of(text(0)), initialMessages = earlier),
    )
    conversation = talk
    val question = pictures.map { Content.ImageFile(it) as Content } + Content.Text(text(messages.length() - 1))
    talk.sendMessageAsync(
      Contents.of(question),
      object : MessageCallback {
        override fun onMessage(message: Said) {
          val words = message.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }
          if (words.isNotEmpty()) send(reply, PIECE, words)
        }

        override fun onDone() = finish(reply, DONE, "")

        override fun onError(throwable: Throwable) {
          // Pressing Stop also arrives here.
          val stopped = throwable is java.util.concurrent.CancellationException
          finish(reply, FAILED, if (stopped) "ai_stopped" else "ai_engine")
        }
      },
    )
  }

  // The graphics chip is much faster where it works. Where it does not, the engine can end the
  // whole process, which no code can catch: so a note is left before trying, and a phone that
  // still has the note next time uses the processor.
  private fun load(path: String, gpu: Boolean, eyes: Boolean) {
    // The part that sees pictures is only loaded once a picture is asked about.
    if (engine != null && loaded == path && (loadedEyes || !eyes)) return
    conversation?.close()
    conversation = null
    engine?.close()
    engine = null
    val note = File(filesDir, "assistant-gpu-" + File(path).name)
    if (gpu && !note.exists()) {
      note.createNewFile()
      try {
        engine = start(path, Backend.GPU(), if (eyes) Backend.GPU() else null)
      } catch (error: Exception) {
        android.util.Log.w("ScaleNote", "the graphics chip was not usable: " + error.javaClass.simpleName)
      }
      // It worked, so it is tried again next time. A failure keeps the note.
      if (engine != null) note.delete()
    }
    if (engine == null) engine = start(path, Backend.CPU(), if (eyes) Backend.CPU() else null)
    loaded = path
    loadedEyes = eyes
  }

  private fun start(path: String, backend: Backend, vision: Backend?): Engine {
    val started = Engine(
      EngineConfig(modelPath = path, backend = backend, visionBackend = vision, maxNumTokens = 4096, maxNumImages = if (vision == null) null else 2, cacheDir = cacheDir.path),
    )
    started.initialize()
    return started
  }

  private fun finish(reply: Messenger, what: Int, text: String) {
    busy = false
    main.removeCallbacks(idle)
    main.postDelayed(idle, IDLE_MS)
    send(reply, what, text)
  }

  private fun send(reply: Messenger, what: Int, text: String) {
    val message = Message.obtain(null, what)
    message.data = Bundle().apply { putString("text", text) }
    try {
      reply.send(message)
    } catch (error: Exception) {
      android.util.Log.w("ScaleNote", "the answer had nowhere to go", error)
    }
  }

  companion object {
    const val ASK = 1
    const val CANCEL = 2
    const val OFF = 3
    const val PIECE = 4
    const val DONE = 5
    const val FAILED = 6
    private const val IDLE_MS = 5L * 60 * 1000
  }
}
`;
}

// `tauri android init` writes Tauri's own launcher icons into the generated project and does not
// use the ones in src-tauri/icons/android, so the app showed the Tauri logo. The ScaleNote icons
// are copied over them. Files with the same name are replaced; the rest of the project is left alone.
export async function installIcons(from, to) {
  const entries = await readdir(from).catch(() => []);
  if (!entries.some((name) => name.startsWith("mipmap-"))) throw new Error(`no launcher icons found in ${from}`);
  await cp(from, to, { recursive: true, force: true });
  // Trust but check: the adaptive icon must now be ours, byte for byte.
  const ours = await readFile(path.join(from, "mipmap-anydpi-v26", "ic_launcher.xml"));
  const copied = await readFile(path.join(to, "mipmap-anydpi-v26", "ic_launcher.xml"));
  if (!ours.equals(copied)) throw new Error("the launcher icons were not copied");
  return entries;
}

async function findFile(dir, name) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = await findFile(full, name);
      if (found) return found;
    } else if (entry.name === name) {
      return full;
    }
  }
  return null;
}

async function main() {
  const root = path.join("src-tauri", "gen", "android", "app", "src", "main");
  const manifest = path.join(root, "AndroidManifest.xml");
  const activity = await findFile(root, "MainActivity.kt");
  if (!activity) throw new Error("MainActivity.kt was not found; run the Android init step first");
  await writeFile(manifest, patchManifest(await readFile(manifest, "utf8")));
  const activityText = await readFile(activity, "utf8");
  await writeFile(activity, patchActivity(activityText));
  const pkg = /^package\s+([^\s]+)\s*$/m.exec(activityText)[1];
  await writeFile(path.join(path.dirname(activity), "ApkInstaller.kt"), apkInstallerSource(pkg));
  await writeFile(path.join(path.dirname(activity), "ApkFileProvider.kt"), apkFileProviderSource(pkg));
  await writeFile(path.join(path.dirname(activity), "NetworkBridge.kt"), networkBridgeSource(pkg));
  await writeFile(path.join(path.dirname(activity), "BackupBridge.kt"), backupBridgeSource(pkg));
  await writeFile(path.join(path.dirname(activity), "FolderBridge.kt"), folderBridgeSource(pkg));
  await writeFile(path.join(path.dirname(activity), "RendererGuard.kt"), rendererGuardSource(pkg));
  await writeFile(path.join(path.dirname(activity), "ShareBridge.kt"), shareBridgeSource(pkg));
  const gradle = path.join("src-tauri", "gen", "android", "app", "build.gradle.kts");
  await writeFile(path.join(path.dirname(activity), "AssistantBridge.kt"), assistantBridgeSource(pkg));
  await writeFile(path.join(path.dirname(activity), "AssistantService.kt"), assistantServiceSource(pkg));
  await writeFile(path.join(path.dirname(activity), "SecretBox.kt"), secretBoxSource(pkg));
  await writeFile(gradle, patchEngineDependency(patchGradle(await readFile(gradle, "utf8"))));
  const rootGradle = path.join("src-tauri", "gen", "android", "build.gradle.kts");
  await writeFile(rootGradle, patchRootGradle(await readFile(rootGradle, "utf8")));
  const buildSrc = path.join("src-tauri", "gen", "android", "buildSrc", "build.gradle.kts");
  await writeFile(buildSrc, patchBuildSrc(await readFile(buildSrc, "utf8")));
  await writeFile(path.join("src-tauri", "gen", "android", "app", "proguard-scalenote.pro"), keepRules(pkg));
  console.log("patched", gradle);
  await mkdir(path.join(root, "res", "xml"), { recursive: true });
  await writeFile(path.join(root, "res", "xml", "extraction_rules.xml"), EXTRACTION_RULES_XML);
  await writeFile(path.join(root, "res", "xml", "backup_rules.xml"), BACKUP_RULES_XML);
  await writeFile(path.join(root, "res", "xml", "apk_paths.xml"), APK_PATHS_XML);
  console.log("patched", manifest);
  console.log("patched", activity);
  await installIcons(path.join("src-tauri", "icons", "android"), path.join(root, "res"));
  console.log("installed the ScaleNote launcher icons");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
