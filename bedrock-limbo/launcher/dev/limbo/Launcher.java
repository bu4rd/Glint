package dev.limbo;

import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * Why a jar at all: the server itself is a native Rust program. This class only unpacks the
 * binary that matches this machine and runs it, forwarding the exit code. Nothing else.
 */
public final class Launcher {
    public static void main(String[] args) throws Exception {
        String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
        String arch = System.getProperty("os.arch", "").toLowerCase(Locale.ROOT);
        String o = os.contains("win") ? "windows" : os.contains("mac") ? "macos" : "linux";
        String a = (arch.contains("aarch64") || arch.contains("arm64")) ? "aarch64" : "x86_64";
        String exe = o.equals("windows") ? "bedrock-limbo.exe" : "bedrock-limbo";

        byte[] bin = read("/native/" + o + "-" + a + "/" + exe);
        if (bin == null) {
            System.err.println("[limbo] this jar has no native build for " + o + "-" + a
                    + " (it ships linux-x86_64, linux-aarch64 and windows-x86_64).");
            System.exit(1);
            return;
        }

        Path dir = Paths.get(".limbo-native");
        Files.createDirectories(dir);
        Path target = dir.resolve(exe);
        if (!Files.exists(target) || !Arrays.equals(Files.readAllBytes(target), bin)) {
            Path tmp = Files.createTempFile(dir, "limbo", ".tmp");
            Files.write(tmp, bin);
            try {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            } catch (IOException busy) { // e.g. Windows: old copy still running; keep using it
                Files.deleteIfExists(tmp);
            }
        }
        target.toFile().setExecutable(true);

        List<String> cmd = new ArrayList<String>();
        cmd.add(target.toAbsolutePath().toString());
        cmd.addAll(Arrays.asList(args));
        final Process p = new ProcessBuilder(cmd).inheritIO().start();
        Runtime.getRuntime().addShutdownHook(new Thread() {
            @Override public void run() { p.destroy(); }
        });
        System.exit(p.waitFor());
    }

    private static byte[] read(String resource) throws IOException {
        InputStream in = Launcher.class.getResourceAsStream(resource);
        if (in == null) return null;
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }
}
