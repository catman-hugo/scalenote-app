import { readFileSync } from "node:fs";
// Calls the real patch functions on text shaped like the files `tauri android init` writes
// (the Tauri 2.12.4 template, with the example identifier used everywhere in this repository).
import test from "node:test";
import assert from "node:assert/strict";
import { patchManifest, patchActivity, patchGradle, keepRules, networkBridgeSource, apkInstallerSource, apkFileProviderSource, shareBridgeSource, APK_PATHS_XML, patchEngineDependency, patchRootGradle, patchBuildSrc, assistantBridgeSource, assistantServiceSource, secretBoxSource, backupBridgeSource, rendererGuardSource, EXTRACTION_RULES_XML, BACKUP_RULES_XML, LITERTLM, KOTLIN } from "../scripts/patch-android.mjs";
import { folderBridgeSource } from "../scripts/android-folder.mjs";

const MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:icon="@mipmap/ic_launcher">
        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            android:launchMode="singleTask"
            android:label="@string/main_activity_title"
            android:name=".MainActivity"
            android:exported="true">
        </activity>
    </application>
</manifest>
`;

const ACTIVITY = `package local.example.scalenote

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }
}
`;

test("the manifest asks Android to shorten the window for the keyboard", () => {
  const out = patchManifest(MANIFEST);
  assert.match(out, /android:windowSoftInputMode="adjustResize"/);
  assert.match(out, /android:name="\.MainActivity"\s+android:taskAffinity=""\s+android:windowSoftInputMode/);
  assert.match(out, /<activity[\s\S]*<\/activity>\s*<provider/, "the provider sits inside the application, after the activity");
});

test("the manifest gets the install permission and a provider of its own, once", () => {
  const out = patchManifest(MANIFEST);
  assert.equal(out.split("REQUEST_INSTALL_PACKAGES").length, 2);
  assert.match(out, /android:authorities="\$\{applicationId\}\.apkprovider"/);
  assert.match(out, /android:exported="false"/);
  assert.match(out, /@xml\/apk_paths/);
});

test("the shared folder is only the updates folder of the cache", () => {
  assert.match(APK_PATHS_XML, /<cache-path name="updates" path="updates\/" \/>/);
  assert.equal((APK_PATHS_XML.match(/-path /g) || []).length, 1);
});

test("the installer source checks the address, size and file type before installing", () => {
  const out = apkInstallerSource("local.example.scalenote");
  assert.match(out, /^package local\.example\.scalenote$/m);
  assert.match(out, /releases\/download\//);
  assert.match(out, /maxBytes/);
  assert.match(out, /canRequestPackageInstalls/);
  assert.match(out, /'P'\.code/);
  assert.match(out, /ACTION_MANAGE_UNKNOWN_APP_SOURCES/);
  assert.match(out, /apkprovider/);
});

test("the installer reports how much of the file has come in, as plain numbers, at most four times a second", () => {
  const out = apkInstallerSource("local.example.scalenote");
  assert.match(out, /__scalenoteInstallProgress\(" \+ done \+ "," \+ length \+ "\)/);
  assert.match(out, /fun reportProgress\(done: Long, length: Long\)/);
  assert.match(out, /now - lastReport >= 250/);
  assert.match(out, /val length = connection\.contentLengthLong/);
});

test("the manifest gets the three network permissions once each", () => {
  const out = patchManifest(MANIFEST);
  for (const name of ["ACCESS_NETWORK_STATE", "ACCESS_WIFI_STATE", "CHANGE_WIFI_MULTICAST_STATE"]) assert.equal(out.split(name).length, 2, name);
  assert.equal(patchManifest(out), out);
});

test("the network bridge holds the multicast lock only while the app is open and answers yes or no", () => {
  const bridge = networkBridgeSource("local.example.scalenote");
  assert.match(bridge, /^package local\.example\.scalenote$/m);
  assert.match(bridge, /createMulticastLock/);
  assert.match(bridge, /fun isWifi\(\): Boolean/);
  assert.match(bridge, /TRANSPORT_WIFI/);
  assert.match(bridge, /\?: return true/, "an unknown network never blocks");
  const activity = patchActivity(ACTIVITY);
  assert.match(activity, /override fun onResume\(\) \{\n    super\.onResume\(\)\n    network\.holdMulticast\(\)/);
  assert.match(activity, /override fun onPause\(\) \{\n    network\.releaseMulticast\(\)\n    super\.onPause\(\)/);
  assert.match(activity, /addJavascriptInterface\(network, "ScaleNoteNetwork"\)/);
});

test("a manifest missing the application entry is refused", () => {
  assert.throws(() => patchManifest('<manifest><x android:name=".MainActivity"/></manifest>'), /application/);
});

test("patching the manifest twice changes nothing more", () => {
  const once = patchManifest(MANIFEST);
  assert.equal(patchManifest(once), once);
});

test("a manifest with an existing keyboard setting is left alone", () => {
  const own = MANIFEST.replace('android:exported="true"', 'android:exported="true" android:windowSoftInputMode="adjustPan"');
  const out = patchManifest(own);
  assert.doesNotMatch(out, /adjustResize/);
  assert.match(out, /adjustPan/);
});

test("a manifest without the main activity is refused", () => {
  assert.throws(() => patchManifest("<manifest></manifest>"), /MainActivity/);
});

test("the activity keeps its package and pads the content for the keyboard", () => {
  const out = patchActivity(ACTIVITY);
  assert.match(out, /^package local\.example\.scalenote$/m);
  assert.match(out, /class MainActivity : TauriActivity\(\)/);
  assert.match(out, /enableEdgeToEdge\(\)\n    super\.onCreate\(savedInstanceState\)\n    shortenForKeyboard\(\)/);
  assert.match(out, /Type\.ime\(\)\)\.bottom/);
  assert.match(out, /Build\.VERSION_CODES\.R/);
  assert.match(out, /addJavascriptInterface\(ApkInstaller\(this, webView\), "ScaleNoteInstaller"\)/);
});

test("the activity patch is stable when run on its own output", () => {
  const once = patchActivity(ACTIVITY);
  assert.equal(patchActivity(once), once);
});

test("a file that is not a Tauri activity is refused", () => {
  assert.throws(() => patchActivity("package a.b\nclass Other {}\n"), /Tauri/);
  assert.throws(() => patchActivity("class MainActivity : TauriActivity()"), /package/);
});

// ---- launcher icons ----
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { installIcons } from "../scripts/patch-android.mjs";

const REPO_ICONS = path.join(import.meta.dirname, "..", "src-tauri", "icons", "android");

test("the icons in the repository are a complete adaptive icon set", () => {
  const xml = fs.readFileSync(path.join(REPO_ICONS, "mipmap-anydpi-v26", "ic_launcher.xml"), "utf8");
  assert.match(xml, /@mipmap\/ic_launcher_foreground/);
  assert.match(xml, /@color\/ic_launcher_background/);
  assert.match(fs.readFileSync(path.join(REPO_ICONS, "values", "ic_launcher_background.xml"), "utf8"), /name="ic_launcher_background"/);
  for (const density of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]) {
    for (const name of ["ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"]) {
      const file = path.join(REPO_ICONS, `mipmap-${density}`, name);
      assert.ok(fs.statSync(file).size > 200, `${density}/${name} exists and is not empty`);
      assert.deepEqual([...fs.readFileSync(file).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${density}/${name} is a png`);
    }
  }
});

test("the ScaleNote icons replace the generated ones and nothing else is touched", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "icons-"));
  const res = path.join(dir, "res");
  fs.mkdirSync(path.join(res, "mipmap-hdpi"), { recursive: true });
  fs.mkdirSync(path.join(res, "mipmap-anydpi-v26"), { recursive: true });
  fs.writeFileSync(path.join(res, "mipmap-hdpi", "ic_launcher.png"), "tauri default");
  fs.writeFileSync(path.join(res, "mipmap-anydpi-v26", "ic_launcher.xml"), "<adaptive-icon>tauri</adaptive-icon>");
  fs.writeFileSync(path.join(res, "unrelated.txt"), "keep me");
  await installIcons(REPO_ICONS, res);
  assert.deepEqual(fs.readFileSync(path.join(res, "mipmap-hdpi", "ic_launcher.png")), fs.readFileSync(path.join(REPO_ICONS, "mipmap-hdpi", "ic_launcher.png")));
  assert.match(fs.readFileSync(path.join(res, "mipmap-anydpi-v26", "ic_launcher.xml"), "utf8"), /ic_launcher_foreground/);
  assert.equal(fs.readFileSync(path.join(res, "unrelated.txt"), "utf8"), "keep me");
  assert.ok(fs.existsSync(path.join(res, "values", "ic_launcher_background.xml")));
});

test("missing icons stop the build instead of shipping the default logo", async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "noicons-"));
  await assert.rejects(installIcons(empty, path.join(empty, "res")), /no launcher icons/);
  await assert.rejects(installIcons(path.join(empty, "nope"), path.join(empty, "res")), /no launcher icons/);
});

test("our provider has a name of its own, so no component name appears twice", () => {
  // The Tauri template declares androidx.core.content.FileProvider itself.
  const template = MANIFEST.replace("</application>", '<provider android:name="androidx.core.content.FileProvider" android:authorities="${applicationId}.fileprovider" android:exported="false" android:grantUriPermissions="true" /></application>');
  const out = patchManifest(template);
  const names = [...out.matchAll(/<(?:activity|provider|service|receiver)[^>]*?android:name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], "no component is declared twice: " + names.join(", "));
  assert.ok(names.includes(".ApkFileProvider"));
  assert.match(apkFileProviderSource("local.example.scalenote"), /class ApkFileProvider : FileProvider\(\)/);
});

test("the share menu lists ScaleNote for text, pictures, PDFs and markdown, inside the main activity, once", () => {
  const out = patchManifest(MANIFEST);
  const activity = out.slice(out.indexOf("<activity"), out.indexOf("</activity>"));
  for (const want of ["android.intent.action.SEND\"", "android.intent.action.SEND_MULTIPLE", 'android:mimeType="text/plain"', 'android:mimeType="image/*"', 'android:mimeType="application/pdf"', 'android:mimeType="text/markdown"']) {
    assert.ok(activity.includes(want), want);
  }
  assert.equal(patchManifest(out), out, "a second run adds nothing");
  assert.equal(out.split("SEND_MULTIPLE").length, 2);
  assert.doesNotMatch(out, /android.intent.action.VIEW/, "not offered as the app that opens files");
});

test("a share is refused at build time when the activity could start twice", () => {
  assert.throws(() => patchManifest(MANIFEST.replace(' android:launchMode="singleTask"', "")), /singleTask/);
});

test("the activity hands shares and the New page shortcut to the bridge, once per request", () => {
  const out = patchActivity(ACTIVITY);
  assert.match(out, /if \(savedInstanceState == null\) share\.receive\(intent\)/);
  assert.match(out, /override fun onNewIntent\(intent: Intent\)[\s\S]*share\.receive\(intent\)/);
  assert.match(out, /addJavascriptInterface\(share, "ScaleNoteShare"\)/);
});

test("the share bridge copies files into its own folder with limits and gives the page JSON only", () => {
  const src = shareBridgeSource("local.example.scalenote");
  assert.match(src, /^package local\.example\.scalenote$/m);
  assert.match(src, /File\(activity\.cacheDir, "scalenote-shared"\)/, "the folder Rust takes files from");
  assert.match(src, /maxFileBytes = 64L \* 1024 \* 1024/);
  assert.match(src, /total > maxFileBytes/);
  assert.match(src, /maxFiles = 20/);
  assert.match(src, /UUID\.randomUUID\(\)/, "names are never taken as they come");
  assert.match(src, /substringAfterLast\('\/'\)/);
  assert.match(src, /uri\.scheme != "content" && uri\.scheme != "file"/);
  assert.match(src, /intent\.action = null/, "handled once");
  assert.doesNotMatch(src, /evaluateJavascript/, "nothing shared is ever put into the page as code");
  assert.match(src, /@JavascriptInterface\n  fun take\(\): String/);
  assert.match(src, /take\(25\)/, "the shortcut label is short and comes from the page");
});

// The parts of app/build.gradle.kts that the patch looks at, as the Tauri 2.12.4 template writes them.
const GRADLE = `import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
}

android {
    compileSdk = 37
    defaultConfig {
        applicationId = "local.example.scalenote"
    }
    buildTypes {
        getByName("debug") {
            isDebuggable = true
        }
        getByName("release") {
            optimization {
               enable = true
            }
        }
    }
}
`;

test("release builds are signed from keystore.properties, when that file is there", () => {
  const out = patchGradle(GRADLE);
  assert.match(out, /^import java\.util\.Properties\nimport java\.io\.FileInputStream\n/);
  assert.match(out, /signingConfigs \{[\s\S]*rootProject\.file\("keystore\.properties"\)[\s\S]*if \(keystoreFile\.exists\(\)\)[\s\S]*create\("release"\)[\s\S]*\}\n    buildTypes \{/);
  assert.match(out, /getByName\("release"\) \{\n            signingConfigs\.findByName\("release"\)\?\.let \{ signingConfig = it \}\n            optimization/);
  assert.match(out, /getByName\("debug"\) \{\n            isDebuggable = true/, "the debug build is left alone");
  assert.equal(patchGradle(out), out, "running it twice changes nothing");
});

test("the Gradle patch stops when the generated file looks different", () => {
  assert.throws(() => patchGradle(GRADLE.replace("    buildTypes {", "    types {")), /buildTypes/);
  assert.throws(() => patchGradle(GRADLE.replace('getByName("release")', 'getByName("other")')), /release build type/);
  assert.throws(() => patchGradle(GRADLE.replace("import java.util.Properties\n", "")), /Properties/);
});

test("the shrinking of the release build keeps our classes and what the page calls", () => {
  const rules = keepRules("local.example.scalenote");
  assert.match(rules, /^-keep class local\.example\.scalenote\.\*\* \{ \*; \}$/m);
  assert.match(rules, /@android\.webkit\.JavascriptInterface <methods>;/);
});

test("the engine gets its own process and may use the graphics chip, once", () => {
  const out = patchManifest(patchManifest(MANIFEST));
  assert.equal(out.split("AssistantService").length, 2);
  assert.match(out, /android:process=":assistant"\s+android:exported="false"/);
  assert.match(out, /libOpenCL\.so" android:required="false"/);
});

test("the engine is pinned and the Kotlin compiler is raised, never lowered", () => {
  const app = patchEngineDependency("dependencies {\n}\n");
  assert.ok(app.includes(`implementation("${LITERTLM}")`));
  assert.equal(patchEngineDependency(app), app);
  const line = (v) => `classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:${v}")`;
  assert.equal(patchRootGradle(line("2.2.10")), line(KOTLIN));
  assert.equal(patchRootGradle(line("2.10.0")), line("2.10.0"));
  assert.throws(() => patchRootGradle("plugins {}"));
  assert.throws(() => patchEngineDependency("android {}"));
});

test("the page can only point the engine at a model inside the app's own folder", () => {
  const bridge = assistantBridgeSource("local.example.scalenote");
  assert.match(bridge, /canonicalFile/);
  assert.match(bridge, /startsWith\(own\)/);
  assert.match(bridge, /JSONObject\.quote\(text\)/);
  // Nothing of the engine is loaded in the app's own process.
  assert.doesNotMatch(bridge, /litertlm\.[A-Z]/);
  assert.match(assistantServiceSource("local.example.scalenote"), /^package local\.example\.scalenote$/m);
});

test("pictures reach the engine as files, and only a few", () => {
  const bridge = assistantBridgeSource("local.example.scalenote");
  assert.match(bridge, /minOf\(list\.length\(\), 2\)/);
  assert.match(bridge, /startsWith\("data:image\/"\)/);
  const service = assistantServiceSource("local.example.scalenote");
  assert.match(service, /visionBackend = vision/);
  assert.match(service, /Content\.ImageFile/);
});

test("the key that protects a secret never leaves the Keystore", () => {
  const box = secretBoxSource("local.example.scalenote");
  assert.match(box, /AndroidKeyStore/);
  assert.match(box, /AES\/GCM\/NoPadding/);
  assert.doesNotMatch(box, /\.encoded|SecretKeySpec/);
  assert.match(patchActivity("package local.example.scalenote\n\nclass MainActivity : TauriActivity()"), /scalenoteSeal/);
});

test("buildSrc names the same Kotlin compiler", () => {
  const out = patchBuildSrc('dependencies {\n    implementation("com.android.tools.build:gradle:9.3.1")\n}\n');
  assert.ok(out.includes(`    implementation("org.jetbrains.kotlin:kotlin-gradle-plugin:${KOTLIN}")`));
  assert.equal(patchBuildSrc(out), out);
  assert.throws(() => patchBuildSrc("dependencies {}"));
});

test("Android's own backup never takes the keys, the pairings or the models", () => {
  const out = patchManifest(MANIFEST);
  assert.match(out, /<application\s+android:dataExtractionRules="@xml\/extraction_rules"\s+android:fullBackupContent="@xml\/backup_rules"/);
  for (const path of ["keys/", "ai/", "sync-peers.txt", "sync-device.txt"]) {
    assert.equal(EXTRACTION_RULES_XML.split(`path="${path}"`).length, 3, "for the cloud and for a new phone");
    assert.ok(BACKUP_RULES_XML.includes(`path="${path}"`));
  }
  assert.ok(!/path="(vault|\.)"/.test(EXTRACTION_RULES_XML), "the notes are not left out");
});

test("an update is compared with the installed app before Android's installer opens", () => {
  const code = apkInstallerSource("org.example.app");
  assert.ok(code.indexOf("if (!isGenuine(file))") < code.indexOf("openInstaller(file)"));
  assert.match(code, /theirs\.packageName != context\.packageName/);
});

test("a share cannot hand ScaleNote its own private files", () => {
  const code = shareBridgeSource("org.example.app");
  assert.match(code, /val source = notOurs\(uri\) \?: return null/);
  assert.match(code, /openInputStream\(source\)/);
  assert.ok(!code.includes("openInputStream(uri)"));
});

test("the backup is read back before it counts as saved, and a dead web view starts the app again", () => {
  assert.match(backupBridgeSource("org.example.app"), /written\.contentEquals\(kept\)/);
  const config = readFileSync(new URL("../.cargo/config.toml", import.meta.url), "utf8");
  assert.match(config, /WRY_RUSTWEBVIEWCLIENT_CLASS_EXTENSION[\s\S]*onRenderProcessGone[\s\S]*RendererGuard\.restart/);
  assert.match(rendererGuardSource("org.example.app"), /object RendererGuard/);
});

test("the folder of one's own asks for no storage permission and never removes a folder", () => {
  const manifest = patchManifest(MANIFEST);
  assert.ok(!/EXTERNAL_STORAGE/.test(manifest));
  const activity = patchActivity(ACTIVITY);
  const kotlin = folderBridgeSource("org.example.app");
  // Rust calls these by name (src/linked.rs); a changed name would only show on a phone.
  const rust = readFileSync(new URL("../src-tauri/src/linked.rs", import.meta.url), "utf8");
  for (const name of ["folderKey", "folderList", "folderRead", "folderWrite", "folderRemove"]) {
    assert.ok(rust.includes(`"${name}"`) && activity.includes(`fun ${name}(`), name);
  }
  assert.match(activity, /addJavascriptInterface\(folder, "ScaleNoteFolder"\)/);
  // What is removed comes from the list of files, which holds no folders.
  assert.match(kotlin, /fun remove\(path: String\): Boolean \{\s+val gone = DocumentsContract\.deleteDocument\(resolver, place\(files\[path\]/);
});
