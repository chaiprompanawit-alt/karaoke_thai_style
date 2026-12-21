import app.karaoke.tv.KaraokeServer;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/** เทสต์เซิร์ฟเวอร์ของแอปบนคอมพิวเตอร์ เรียกผ่านทั้ง localhost (เหมือนหน้าทีวี) และ IP ใน Wi-Fi (เหมือนมือถือ) */
public class ServerCheck {
    static int port, failed;

    static String ask(String host, String request, String body) throws IOException {
        try (Socket s = new Socket(host, port)) {
            s.setSoTimeout(5000);
            String h = request.contains("Host:") ? "" : "Host: " + host + ":" + port + "\r\n";
            byte[] b = body.getBytes(StandardCharsets.UTF_8);
            s.getOutputStream().write((request + "\r\n" + h + (request.contains("Content-Length") ? "" : "Content-Length: " + b.length + "\r\n") + "\r\n").getBytes(StandardCharsets.UTF_8));
            s.getOutputStream().write(b);
            return new String(s.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        }
    }
    static void check(String name, boolean ok) { System.out.println((ok ? "ผ่าน  " : "ตก    ") + name); if (!ok) failed++; }
    static boolean status(String answer, int code) { return answer.startsWith("HTTP/1.1 " + code + " "); }

    public static void main(String[] args) throws Exception {
        Path pages = Paths.get(args[0]);
        File kept = File.createTempFile("karaoke", ".json");
        kept.delete();
        kept.deleteOnExit();
        KaraokeServer server = new KaraokeServer(28787, "4321", kept, n -> Files.newInputStream(pages.resolve(n)));
        port = server.port();
        String lan = null;
        for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces()))
            if (n.isUp() && !n.isLoopback()) for (InetAddress a : Collections.list(n.getInetAddresses())) if (lan == null && a.isSiteLocalAddress()) lan = a.getHostAddress();
        if (lan == null) { System.out.println("ข้าม  เครื่องนี้ไม่มี Wi-Fi หรือสายแลน"); System.exit(1); }

        check("ทีวีได้หน้าโหมดทีวี", ask("127.0.0.1", "GET / HTTP/1.1", "").contains("class=\"tv\""));
        check("มือถือได้หน้ารีโมท", ask(lan, "GET / HTTP/1.1", "").contains("id=\"gate\""));
        check("มือถือเรียกของทีวีไม่ได้", status(ask(lan, "GET /api/tv/info HTTP/1.1", ""), 403) && status(ask(lan, "POST /api/yt/search HTTP/1.1", "{}"), 403));
        ask("127.0.0.1", "POST /api/tv/saved HTTP/1.1", "{\"คิว\":1}");
        ask("127.0.0.1", "POST /api/tv/saved HTTP/1.1", "{\"คิว\":2}");
        check("คิวลงไฟล์ทันที และมือถืออ่านไม่ได้", new String(Files.readAllBytes(kept.toPath()), StandardCharsets.UTF_8).equals("{\"คิว\":2}")
            && ask("127.0.0.1", "GET /api/tv/saved HTTP/1.1", "").endsWith("{\"คิว\":2}") && status(ask(lan, "GET /api/tv/saved HTTP/1.1", ""), 403));
        check("ไม่มีรหัสสั่งไม่ได้", status(ask(lan, "POST /api/remote/do HTTP/1.1", "{}"), 401));
        check("ชื่อโดเมนแปลกถูกปฏิเสธ", status(ask("127.0.0.1", "GET / HTTP/1.1\r\nHost: evil.example", ""), 403));
        check("POST จากเว็บอื่นถูกปฏิเสธ", status(ask(lan, "POST /api/remote/do HTTP/1.1\r\nX-Pin: 4321\r\nOrigin: http://evil.example", "{}"), 403));
        check("อ่านไฟล์นอกโฟลเดอร์ไม่ได้", status(ask(lan, "GET /../package.json HTTP/1.1", ""), 404) && status(ask(lan, "GET /%2e%2e/package.json HTTP/1.1", ""), 404));
        check("ข้อมูลใหญ่เกินถูกปฏิเสธ", status(ask(lan, "POST /api/remote/do HTTP/1.1\r\nX-Pin: 4321\r\nContent-Length: 99999999", ""), 400));
        check("ทีวีไม่ได้เปิดหน้าอยู่ บอกมือถือ", status(ask(lan, "POST /api/remote/do HTTP/1.1\r\nX-Pin: 4321", "{}"), 504));

        // หน้าทีวีปลอม ตอบทุกคำสั่งด้วยข้อความเดิมกลับไป
        Socket tv = new Socket("127.0.0.1", port);
        tv.getOutputStream().write(("GET /api/tv/events HTTP/1.1\r\nHost: localhost\r\n\r\n").getBytes());
        BufferedReader events = new BufferedReader(new InputStreamReader(tv.getInputStream(), StandardCharsets.UTF_8));
        BlockingQueue<String> got = new LinkedBlockingQueue<>();
        Thread t = new Thread(() -> {
            try {
                for (String l; (l = events.readLine()) != null; ) if (l.startsWith("data: ")) {
                    got.add(l);
                    ask("127.0.0.1", "POST /api/tv/reply?id=" + l.replaceAll(".*\"id\":(\\d+).*", "$1") + " HTTP/1.1", "{\"ok\":\"เพลง\"}");
                }
            } catch (IOException ignored) { }
        });
        t.setDaemon(true);
        t.start();
        Thread.sleep(300);
        String answer = ask(lan, "POST /api/remote/do HTTP/1.1\r\nX-Pin: 4321", "{\"q\":\"ทะเล\\\"ใจ\"}\n\ndata: ปลอม");
        check("คำสั่งถึงทีวีและคำตอบกลับมา", answer.endsWith("{\"ok\":\"เพลง\"}"));
        String line = got.poll(1, TimeUnit.SECONDS);
        check("แทรกข้อความปลอมในสายไม่ได้", line != null && line.contains("ทะเล") && line.contains("\\u000a") && got.isEmpty());

        // มือถือเปิดค้าง ต้องได้สภาพล่าสุด
        ask("127.0.0.1", "POST /api/tv/state HTTP/1.1", "{\"n\":1}");
        Socket phone = new Socket(lan, port);
        phone.setSoTimeout(3000);
        phone.getOutputStream().write(("GET /api/remote/events?pin=4321 HTTP/1.1\r\nHost: " + lan + "\r\n\r\n").getBytes());
        BufferedReader r = new BufferedReader(new InputStreamReader(phone.getInputStream(), StandardCharsets.UTF_8));
        String first; do first = r.readLine(); while (!first.startsWith("data: "));
        ask("127.0.0.1", "POST /api/tv/state HTTP/1.1", "{\"n\":2}");
        String second; do second = r.readLine(); while (!second.startsWith("data: "));
        check("มือถือได้สภาพล่าสุดทันทีและทุกครั้งที่เปลี่ยน", first.endsWith("{\"n\":1}") && second.endsWith("{\"n\":2}"));

        for (int i = 0; i < 9; i++) ask(lan, "GET /api/remote/check?pin=" + i + " HTTP/1.1", "");
        check("เดารหัสผิดหลายครั้งถูกพัก แม้รหัสต่อมาจะถูก", status(ask(lan, "GET /api/remote/check?pin=4321 HTTP/1.1", ""), 401));
        check("เครื่องอื่นไม่โดนพักตาม", status(ask("127.0.0.1", "GET /api/remote/check?pin=4321 HTTP/1.1", ""), 200));
        System.out.println(failed == 0 ? "ผ่านครบ" : "ไม่ผ่าน " + failed + " ข้อ");
        System.exit(failed == 0 ? 0 : 1);
    }
}
