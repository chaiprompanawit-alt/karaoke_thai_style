package app.karaoke.tv;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

/**
 * เซิร์ฟเวอร์เล็กในทีวี ทำสามอย่าง: ส่งหน้าเว็บ, เป็นทางผ่านไปค้น YouTube, ส่งต่อคำสั่งจากมือถือให้หน้าทีวี
 * ไม่เก็บคิวเอง หน้าทีวีเป็นเจ้าของคิวที่เดียว ไฟล์นี้ไม่ใช้ของ Android เลย จึงรันเทสต์บนคอมพิวเตอร์ได้
 */
public final class KaraokeServer {
    public interface Files { InputStream open(String name) throws IOException; }

    private static final int BODY_MAX = 1024 * 1024;
    private static final int PHONES_MAX = 30;
    private static final int REPLY_SECONDS = 20;
    private static final int BEAT_SECONDS = 10;
    private static final int WRONG_MAX = 8;
    private static final long LOCK_MS = 60_000;

    private static final Pattern HOST = Pattern.compile("(localhost|\\d{1,3}(\\.\\d{1,3}){3})(:\\d+)?");
    private static final Pattern FILE = Pattern.compile("/(lib/)?[a-z0-9-]+\\.(html|css|js|json|jpg|png|mp3)");
    // การ์ดเครือข่ายจำลองและเน็ตมือถือ โทรศัพท์ต่อเข้ามาไม่ได้
    private static final Pattern VIRTUAL = Pattern.compile("(tun|tap|ppp|rmnet|ccmni|dummy|p2p|wg|docker|br-|veth|virbr|tailscale).*");
    private static final Map<String, String> TYPES = new HashMap<>();
    static {
        TYPES.put("html", "text/html; charset=utf-8");
        TYPES.put("css", "text/css; charset=utf-8");
        TYPES.put("js", "text/javascript; charset=utf-8");
        TYPES.put("json", "application/json; charset=utf-8");
        TYPES.put("jpg", "image/jpeg");
        TYPES.put("png", "image/png");
        TYPES.put("mp3", "audio/mpeg");
    }

    private final Files files;
    private final String pin;
    private final File saved;
    private final ServerSocket socket;
    private final ExecutorService pool = new ThreadPoolExecutor(4, 80, 30, TimeUnit.SECONDS, new SynchronousQueue<>());

    private final Object tvLock = new Object();
    private BlockingQueue<String> tv; // สายของหน้าทีวี มีได้สายเดียว
    private final Set<BlockingQueue<String>> phones = ConcurrentHashMap.newKeySet();
    private volatile String state;
    private final AtomicLong ids = new AtomicLong();
    private final Map<String, BlockingQueue<byte[]>> waiting = new ConcurrentHashMap<>();
    private final Map<InetAddress, long[]> wrong = new ConcurrentHashMap<>(); // ใส่รหัสผิดกี่ครั้ง, ครั้งล่าสุดเมื่อไร

    /** ลองพอร์ตที่ให้มาก่อน ถ้ามีโปรแกรมอื่นใช้อยู่ก็ขยับไปพอร์ตถัดไป */
    public KaraokeServer(int port, String pin, File saved, Files files) throws IOException {
        this.files = files;
        this.pin = pin;
        this.saved = saved;
        ServerSocket open = null;
        for (int p = port; open == null; p++) {
            try { open = new ServerSocket(p, 50); } catch (IOException e) { if (p >= port + 10) throw e; }
        }
        socket = open;
        Thread t = new Thread(this::accept, "karaoke-server");
        t.setDaemon(true);
        t.start();
    }

    public int port() { return socket.getLocalPort(); }

    public void stop() {
        try { socket.close(); } catch (IOException ignored) { }
        pool.shutdownNow();
    }

    private void accept() {
        while (!socket.isClosed()) {
            try {
                Socket s = socket.accept();
                try { pool.execute(() -> serve(s)); } catch (RuntimeException full) { s.close(); }
            } catch (IOException e) {
                if (!socket.isClosed()) try { Thread.sleep(200); } catch (InterruptedException stop) { return; }
            }
        }
    }

    // ---------- HTTP ----------
    private static final class Request {
        String method, path;
        final Map<String, String> query = new HashMap<>();
        final Map<String, String> headers = new HashMap<>();
        byte[] body = new byte[0];
        InetAddress from;
        String text() { return new String(body, StandardCharsets.UTF_8); }
    }

    private void serve(Socket s) {
        try (Socket c = s) {
            c.setSoTimeout(15_000);
            c.setTcpNoDelay(true);
            OutputStream out = c.getOutputStream();
            Request r;
            try { r = read(new BufferedInputStream(c.getInputStream())); } catch (IllegalArgumentException e) { send(out, 400, "text/plain", new byte[0]); return; }
            if (r == null) return;
            r.from = c.getInetAddress();
            route(r, out);
        } catch (IOException ignored) {
            // อีกฝั่งวางสายไปแล้ว
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static String line(InputStream in, int[] left) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (int c; (c = in.read()) != '\n'; ) {
            if (c < 0) return null;
            if (--left[0] < 0) throw new IllegalArgumentException();
            if (c != '\r') b.write(c);
        }
        return b.toString("UTF-8");
    }

    private static Request read(InputStream in) throws IOException {
        int[] left = {16 * 1024};
        String first = line(in, left);
        if (first == null) return null;
        String[] parts = first.split(" ");
        if (parts.length != 3) throw new IllegalArgumentException();
        Request r = new Request();
        r.method = parts[0];
        String[] target = parts[1].split("\\?", 2);
        r.path = target[0];
        if (target.length > 1) for (String pair : target[1].split("&")) {
            String[] kv = pair.split("=", 2);
            r.query.put(URLDecoder.decode(kv[0], "UTF-8"), kv.length > 1 ? URLDecoder.decode(kv[1], "UTF-8") : "");
        }
        for (String h; ; ) {
            h = line(in, left);
            if (h == null) return null;
            if (h.isEmpty()) break;
            int colon = h.indexOf(':');
            if (colon > 0) r.headers.put(h.substring(0, colon).toLowerCase(Locale.ROOT), h.substring(colon + 1).trim());
        }
        String length = r.headers.get("content-length");
        if (length != null) {
            int n = Integer.parseInt(length);
            if (n < 0 || n > BODY_MAX) throw new IllegalArgumentException();
            r.body = new byte[n];
            for (int at = 0; at < n; ) {
                int got = in.read(r.body, at, n - at);
                if (got < 0) return null;
                at += got;
            }
        }
        return r;
    }

    private static void head(OutputStream out, int status, String type, String extra) throws IOException {
        out.write(("HTTP/1.1 " + status + " " + (status < 400 ? "OK" : "Error") + "\r\nContent-Type: " + type
            + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff"
            // YouTube ต้องได้ referrer ไม่งั้นจะขึ้น error 153
            + "\r\nReferrer-Policy: strict-origin-when-cross-origin\r\nConnection: close\r\n" + extra + "\r\n").getBytes(StandardCharsets.UTF_8));
    }

    private static void send(OutputStream out, int status, String type, byte[] body) throws IOException {
        head(out, status, type, "Content-Length: " + body.length + "\r\n");
        out.write(body);
        out.flush();
    }

    private static void json(OutputStream out, int status, String body) throws IOException {
        send(out, status, TYPES.get("json"), body.getBytes(StandardCharsets.UTF_8));
    }

    // ---------- เส้นทาง ----------
    private void route(Request r, OutputStream out) throws IOException, InterruptedException {
        String host = r.headers.get("host");
        // กันเว็บอื่นยิงเข้ามาผ่านชื่อโดเมนที่ชี้มาเครื่องนี้
        if (host == null || !HOST.matcher(host).matches()) { json(out, 403, "{\"error\":\"forbidden\"}"); return; }
        String origin = r.headers.get("origin");
        boolean post = r.method.equals("POST");
        if (post && origin != null && !origin.equals("http://" + host)) { json(out, 403, "{\"error\":\"forbidden\"}"); return; }
        if (!post && !r.method.equals("GET")) { json(out, 405, "{\"error\":\"method\"}"); return; }

        boolean here = r.from.isLoopbackAddress();
        if (r.path.startsWith("/api/remote/")) { remote(r, out, post); return; }
        if (r.path.startsWith("/api/")) {
            if (here) tv(r, out, post); else json(out, 403, "{\"error\":\"forbidden\"}");
            return;
        }
        String name = r.path.equals("/") ? (here ? "/index.html" : "/remote.html") : r.path;
        if (post || !FILE.matcher(name).matches()) { send(out, 404, "text/plain", new byte[0]); return; }
        byte[] body;
        try (InputStream in = files.open(name.substring(1))) { body = all(in); } catch (IOException e) { send(out, 404, "text/plain", new byte[0]); return; }
        if (name.equals("/index.html")) {
            // หน้าเดียวกับรุ่นคอมพิวเตอร์ บอกให้รู้ว่าอยู่บนทีวี และวาดที่ 1920 จุดเสมอ (ทีวีรายงานตัวเองแค่ 960)
            body = new String(body, StandardCharsets.UTF_8)
                .replace("<html lang=\"th\">", "<html lang=\"th\" class=\"tv\">")
                .replace("width=device-width, initial-scale=1", "width=1920").getBytes(StandardCharsets.UTF_8);
        }
        send(out, 200, TYPES.get(name.substring(name.lastIndexOf('.') + 1)), body);
    }

    static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        for (int n; (n = in.read(buf)) >= 0; ) b.write(buf, 0, n);
        return b.toByteArray();
    }

    // ---------- หน้าทีวี (เฉพาะในเครื่อง) ----------
    private void tv(Request r, OutputStream out, boolean post) throws IOException, InterruptedException {
        switch ((post ? "POST " : "GET ") + r.path) {
            case "POST /api/yt/search":
            case "POST /api/yt/next":
                proxy(out, "https://www.youtube.com/youtubei/v1/" + r.path.substring(8) + "?prettyPrint=false", r.body);
                return;
            case "GET /api/yt/suggest":
                proxy(out, "https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=th&ie=utf-8&oe=utf-8&q="
                    + URLEncoder.encode(r.query.getOrDefault("q", ""), "UTF-8"), null);
                return;
            case "GET /api/tv/info": {
                StringBuilder urls = new StringBuilder();
                for (String a : addresses()) urls.append(urls.length() > 0 ? "," : "").append(quote(a + ":" + port()));
                json(out, 200, "{\"pin\":" + quote(pin) + ",\"urls\":[" + urls + "],\"phones\":" + phones.size() + "}");
                return;
            }
            case "GET /api/tv/saved": {
                byte[] kept = "{}".getBytes(StandardCharsets.UTF_8);
                synchronized (saved) { if (saved.exists()) try (InputStream in = new FileInputStream(saved)) { kept = all(in); } }
                send(out, 200, TYPES.get("json"), kept);
                return;
            }
            case "POST /api/tv/saved":
                save(r.body);
                json(out, 200, "{}");
                return;
            case "GET /api/tv/events": {
                BlockingQueue<String> mine = new LinkedBlockingQueue<>(200);
                synchronized (tvLock) { tv = mine; }
                try { stream(out, mine); } finally { synchronized (tvLock) { if (tv == mine) tv = null; } }
                return;
            }
            case "POST /api/tv/state": {
                String now = oneLine(r.text());
                state = now;
                for (BlockingQueue<String> phone : phones) push(phone, now);
                json(out, 200, "{}");
                return;
            }
            case "POST /api/tv/reply": {
                BlockingQueue<byte[]> w = waiting.get(r.query.getOrDefault("id", ""));
                if (w != null) w.offer(r.body);
                json(out, w == null ? 404 : 200, "{}");
                return;
            }
            default:
                json(out, 404, "{\"error\":\"not found\"}");
        }
    }

    /** เขียนไฟล์ใหม่ให้ครบก่อนค่อยสลับชื่อ ถอดปลั๊กกลางทางแล้วของเดิมยังอยู่ */
    private void save(byte[] body) throws IOException {
        synchronized (saved) {
            File next = new File(saved.getPath() + ".new");
            try (FileOutputStream f = new FileOutputStream(next)) { f.write(body); f.getFD().sync(); }
            if (!next.renameTo(saved)) throw new IOException("เก็บคิวไม่ได้");
        }
    }

    private void proxy(OutputStream out, String url, byte[] body) throws IOException {
        int status;
        byte[] answer;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(12_000);
            c.setRequestProperty("Accept-Language", "en");
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = c.getOutputStream()) { o.write(body); }
            }
            status = c.getResponseCode();
            try (InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream()) { answer = in == null ? new byte[0] : all(in); }
        } catch (IOException e) {
            json(out, 502, "{\"error\":" + quote(String.valueOf(e.getMessage())) + "}");
            return;
        }
        send(out, status < 400 ? 200 : 502, TYPES.get("json"), answer);
    }

    // ---------- มือถือ ----------
    private boolean allowed(Request r) {
        long now = System.currentTimeMillis();
        long[] w = wrong.get(r.from);
        if (w != null && now - w[1] > LOCK_MS) { wrong.remove(r.from); w = null; }
        if (w != null && w[0] >= WRONG_MAX) return false;
        String given = r.headers.containsKey("x-pin") ? r.headers.get("x-pin") : r.query.get("pin");
        if (pin.equals(given)) { wrong.remove(r.from); return true; }
        wrong.put(r.from, new long[] {w == null ? 1 : w[0] + 1, now});
        return false;
    }

    private void remote(Request r, OutputStream out, boolean post) throws IOException, InterruptedException {
        if (!allowed(r)) { json(out, 401, "{\"error\":\"pin\"}"); return; }
        if (!post && r.path.equals("/api/remote/check")) { json(out, 200, "{}"); return; }
        if (!post && r.path.equals("/api/remote/events")) {
            if (phones.size() >= PHONES_MAX) { json(out, 503, "{\"error\":\"full\"}"); return; }
            BlockingQueue<String> mine = new ArrayBlockingQueue<>(1); // เก็บแค่ภาพล่าสุด มือถือที่หลับไปจะได้ไม่กองค้าง
            phones.add(mine);
            if (state != null) mine.offer(state);
            try { stream(out, mine); } finally { phones.remove(mine); }
            return;
        }
        if (post && r.path.equals("/api/remote/do")) {
            String id = String.valueOf(ids.incrementAndGet());
            BlockingQueue<byte[]> answer = new ArrayBlockingQueue<>(1);
            waiting.put(id, answer);
            try {
                boolean sent;
                synchronized (tvLock) { sent = tv != null && tv.offer("{\"id\":" + id + ",\"body\":" + quote(r.text()) + "}"); }
                byte[] got = sent ? answer.poll(REPLY_SECONDS, TimeUnit.SECONDS) : null;
                if (got == null) json(out, 504, "{\"error\":\"tv\"}"); else send(out, 200, TYPES.get("json"), got);
            } finally { waiting.remove(id); }
            return;
        }
        json(out, 404, "{\"error\":\"not found\"}");
    }

    private static void push(BlockingQueue<String> q, String value) {
        while (!q.offer(value)) q.poll();
    }

    /** ส่งข้อความต่อเนื่องจนกว่าอีกฝั่งจะวางสาย */
    private void stream(OutputStream out, BlockingQueue<String> source) throws IOException, InterruptedException {
        head(out, 200, "text/event-stream; charset=utf-8", "");
        out.write("retry: 1500\n\n".getBytes(StandardCharsets.UTF_8));
        out.flush();
        while (!socket.isClosed()) {
            String data = source.poll(BEAT_SECONDS, TimeUnit.SECONDS);
            out.write((data == null ? ":\n\n" : "data: " + data + "\n\n").getBytes(StandardCharsets.UTF_8));
            out.flush();
        }
    }

    // ---------- ของช่วย ----------
    static String oneLine(String s) { return s.replace('\n', ' ').replace('\r', ' '); }

    static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    /** ที่อยู่ใน Wi-Fi หรือสายแลนที่มือถือต่อเข้ามาได้ */
    static List<String> addresses() {
        List<String> found = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback() || VIRTUAL.matcher(n.getName()).matches()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (a.getAddress().length == 4 && a.isSiteLocalAddress()) found.add(a.getHostAddress());
                }
            }
        } catch (IOException ignored) { }
        return found;
    }
}
