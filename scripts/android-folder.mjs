// The Kotlin side of "Also in a folder on this phone" (1.0.9, a test version). Written into the
// generated Android project by patch-android.mjs.
//
// The person picks one folder on Android's own screen, and the app may then use that folder and
// nothing else. No permission is asked for, and never "access to all files". What has to be
// copied is decided in Rust (core/src/sync/linked.rs); this only lists, reads, writes and removes.
export function folderBridgeSource(pkg) {
  return `package ${pkg}

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

class FolderBridge(private val activity: MainActivity) {
  var webView: WebView? = null
  private val resolver get() = activity.contentResolver
  private val notes get() = activity.getSharedPreferences("scalenote-folder", Context.MODE_PRIVATE)
  private val access = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
  private val maxBytes = 64L * 1024 * 1024
  private val maxFiles = 200_000
  private val maxDepth = 32

  // Android's own name for each file and folder, by its path. Made by list(), used until the next.
  private val files = HashMap<String, String>()
  private val folders = HashMap<String, String>()

  private val picker = activity.registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
    report(if (uri == null) "cancelled" else choose(uri))
  }

  // ---- called by the page ----

  @JavascriptInterface
  fun pick() {
    activity.runOnUiThread {
      try {
        picker.launch(null)
      } catch (error: Exception) {
        problem("no screen to choose a folder", error)
        report("error")
      }
    }
  }

  // What the person knows the folder by, such as "Documents / ScaleNote".
  @JavascriptInterface
  fun label(): String = try {
    val tree = tree()
    val id = DocumentsContract.getTreeDocumentId(tree)
    if (tree.authority == "com.android.externalstorage.documents") {
      id.substringAfter(':').split('/').filter { it.isNotEmpty() }.joinToString(" / ")
    } else {
      nameAndTime(DocumentsContract.buildDocumentUriUsingTree(tree, id)).first
    }
  } catch (error: Exception) {
    ""
  }

  // Gives the access back. The files in the folder stay.
  @JavascriptInterface
  fun forget() {
    val kept = notes.getString("tree", null) ?: return
    notes.edit().remove("tree").apply()
    try {
      resolver.releasePersistableUriPermission(Uri.parse(kept), access)
    } catch (error: Exception) {
      problem("the access was already gone", error)
    }
  }

  // ---- called from Rust (src/linked.rs), never on the main thread ----

  // Which folder, or nothing when Android no longer lets the app use it.
  fun key(): String {
    val kept = notes.getString("tree", null) ?: return ""
    val allowed = resolver.persistedUriPermissions.any { it.uri.toString() == kept && it.isReadPermission && it.isWritePermission }
    return if (allowed) kept else ""
  }

  // Every file as JSON. A folder that cannot be listed whole gives an error, never a short list,
  // because a file that is not in the list counts as deleted.
  fun list(): String {
    val tree = tree()
    files.clear()
    folders.clear()
    folders[""] = DocumentsContract.getTreeDocumentId(tree)
    val found = JSONArray()
    val waiting = ArrayDeque(listOf("" to 0))
    while (waiting.isNotEmpty()) {
      val (folder, depth) = waiting.removeFirst()
      val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folders.getValue(folder))
      val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
      val rows = resolver.query(children, columns, null, null, null) ?: throw IOException("no list")
      rows.use {
        if (it.extras.getBoolean(DocumentsContract.EXTRA_LOADING) || it.extras.getString(DocumentsContract.EXTRA_ERROR) != null) throw IOException("not all there yet")
        while (it.moveToNext()) {
          val name = it.getString(1) ?: throw IOException("no name")
          // Hidden files stay on their own side, and a slash in a name would mean another folder.
          if (name.startsWith(".") || name.contains('/')) continue
          val path = if (folder.isEmpty()) name else folder + "/" + name
          if (it.getString(2) == Document.MIME_TYPE_DIR) {
            if (depth < maxDepth) {
              folders[path] = it.getString(0)
              waiting.add(path to depth + 1)
            }
            continue
          }
          if (found.length() >= maxFiles) throw IOException("too many files")
          files[path] = it.getString(0)
          found.put(JSONObject().put("path", path).put("size", maxOf(0L, it.getLong(3))).put("modified", maxOf(0L, it.getLong(4))))
        }
      }
    }
    return found.toString()
  }

  fun read(path: String, parcel: String) {
    val from = place(files[path] ?: throw IOException("not in the list"))
    val input = resolver.openInputStream(from) ?: throw IOException("cannot be opened")
    input.use { source -> File(parcel).outputStream().use { copy(source, it) } }
  }

  // Gives the time the file has afterwards. Rust reads it back to see that it is whole.
  fun write(path: String, parcel: String, replace: Boolean): Long {
    val to = if (replace) place(files[path] ?: throw IOException("not in the list")) else make(path)
    val output = resolver.openOutputStream(to, "wt") ?: throw IOException("cannot be opened")
    output.use { target -> File(parcel).inputStream().use { copy(it, target) } }
    return maxOf(0L, nameAndTime(to).second)
  }

  // Only ever a file from the list, never a folder: removing a folder takes all that is in it.
  fun remove(path: String): Boolean {
    val gone = DocumentsContract.deleteDocument(resolver, place(files[path] ?: throw IOException("not in the list")))
    if (gone) files.remove(path)
    return gone
  }

  // ---- helpers ----

  private fun choose(uri: Uri): String = try {
    resolver.takePersistableUriPermission(uri, access)
    notes.edit().putString("tree", uri.toString()).apply()
    "chosen"
  } catch (error: Exception) {
    problem("the folder cannot be used", error)
    "error"
  }

  private fun tree(): Uri = Uri.parse(notes.getString("tree", null) ?: throw IOException("no folder"))

  private fun place(id: String): Uri = DocumentsContract.buildDocumentUriUsingTree(tree(), id)

  private fun make(path: String): Uri {
    val parent = folder(path.substringBeforeLast('/', ""))
    // The plainest type there is, so that Android adds no ending of its own to the name.
    val made = create(parent, "application/octet-stream", path.substringAfterLast('/'))
    files[path] = DocumentsContract.getDocumentId(made)
    return made
  }

  private fun folder(path: String): Uri {
    folders[path]?.let { return place(it) }
    val made = create(folder(path.substringBeforeLast('/', "")), Document.MIME_TYPE_DIR, path.substringAfterLast('/'))
    folders[path] = DocumentsContract.getDocumentId(made)
    return made
  }

  // When the name is taken Android makes "name (1)". That would be a second page, so it is undone.
  private fun create(parent: Uri, type: String, name: String): Uri {
    val made = DocumentsContract.createDocument(resolver, parent, type, name) ?: throw IOException("could not be made")
    if (nameAndTime(made).first == name) return made
    DocumentsContract.deleteDocument(resolver, made)
    throw IOException("got another name")
  }

  private fun nameAndTime(document: Uri): Pair<String, Long> {
    val columns = arrayOf(Document.COLUMN_DISPLAY_NAME, Document.COLUMN_LAST_MODIFIED)
    val rows = resolver.query(document, columns, null, null, null) ?: throw IOException("not there")
    return rows.use {
      if (!it.moveToFirst()) throw IOException("not there")
      (it.getString(0) ?: "") to it.getLong(1)
    }
  }

  private fun copy(input: java.io.InputStream, output: java.io.OutputStream) {
    val buffer = ByteArray(256 * 1024)
    var total = 0L
    while (true) {
      val read = input.read(buffer)
      if (read < 0) break
      total += read
      if (total > maxBytes) throw IOException("too large")
      output.write(buffer, 0, read)
    }
    output.flush()
  }

  // The kind of problem only: a message could hold the name of a page.
  fun problem(what: String, error: Throwable) {
    android.util.Log.w("ScaleNote", what + ": " + error.javaClass.simpleName)
  }

  // One of three fixed words, never text from the folder.
  private fun report(status: String) {
    val view = webView ?: return
    view.post { view.evaluateJavascript("window.__scalenoteFolder && window.__scalenoteFolder('" + status + "')", null) }
  }
}
`;
}

// What Rust calls on the activity. Nothing may be thrown through to Rust, so a problem is an
// empty text, false or -1.
export const FOLDER_CALLS = `  // Called from Rust (src/linked.rs).
  fun folderKey(): String = attempt("") { folder.key() }
  fun folderList(): String = attempt("") { folder.list() }
  fun folderRead(path: String, parcel: String): Boolean = attempt(false) { folder.read(path, parcel); true }
  fun folderWrite(path: String, parcel: String, replace: Boolean): Long = attempt(-1L) { folder.write(path, parcel, replace) }
  fun folderRemove(path: String): Boolean = attempt(false) { folder.remove(path) }

  private fun <T> attempt(otherwise: T, work: () -> T): T = try {
    work()
  } catch (error: Throwable) {
    folder.problem("the linked folder", error)
    otherwise
  }
`;
