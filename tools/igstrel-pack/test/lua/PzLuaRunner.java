import java.io.InputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;

/**
 * Minimal offline runner for the shared Igstrel Lua modules using the exact
 * Kahlua fork shipped inside Project Zomboid. It does not start the game.
 * Must be started with the Project Zomboid install directory as the working
 * directory (Kahlua reads stdlib.lua from there).
 */
public class PzLuaRunner {
    static Object platform;
    static Class<?> tableClass;
    static Class<?> threadClass;
    static Method newEnvironment;
    static Method compilerLoadis;
    static Method compilerLoadstring;
    static Method rawset;
    static Method threadCall;
    static Constructor<?> threadCtor;

    static final List<String> MODULES = List.of(
        "shared/Igstrel/IgstrelConfig.lua",
        "shared/Igstrel/IgstrelMods.lua",
        "shared/Igstrel/IgstrelBodies.lua",
        "shared/Igstrel/IgstrelEconomy.lua",
        "shared/Igstrel/IgstrelCalibers.lua",
        "shared/Igstrel/IgstrelMagazineTypes.lua",
        "shared/Igstrel/IgstrelAmmo.lua",
        "shared/Igstrel/IgstrelState.lua",
        "shared/Igstrel/IgstrelStats.lua",
        "shared/Igstrel/IgstrelEnergy.lua",
        "shared/Igstrel/IgstrelMagazines.lua",
        "shared/Igstrel/IgstrelImpact.lua",
        "shared/Igstrel/IgstrelContent.lua",
        "shared/Igstrel/IgstrelPacks.lua"
    );

    public static void main(String[] args) throws Exception {
        if (args.length < 4) {
            System.err.println("usage: PzLuaRunner <pz.jar> <luaRoot> <spec.lua> <case>...");
            System.exit(2);
        }
        Path jar = Paths.get(args[0]);
        Path luaRoot = Paths.get(args[1]);
        Path spec = Paths.get(args[2]);

        URLClassLoader cl = new URLClassLoader(new URL[]{jar.toUri().toURL()});
        Class<?> platformClass = cl.loadClass("se.krka.kahlua.j2se.J2SEPlatform");
        platform = platformClass.getMethod("getInstance").invoke(null);
        newEnvironment = platformClass.getMethod("newEnvironment");
        tableClass = cl.loadClass("se.krka.kahlua.vm.KahluaTable");
        threadClass = cl.loadClass("se.krka.kahlua.vm.KahluaThread");
        Class<?> compilerClass = cl.loadClass("se.krka.kahlua.luaj.compiler.LuaCompiler");
        Class<?> platformInterface = cl.loadClass("se.krka.kahlua.vm.Platform");
        threadCtor = threadClass.getConstructor(java.io.PrintStream.class, platformInterface, tableClass);
        compilerLoadis = compilerClass.getMethod("loadis", InputStream.class, String.class, tableClass);
        compilerLoadstring = compilerClass.getMethod("loadstring", String.class, String.class, tableClass);
        rawset = tableClass.getMethod("rawset", Object.class, Object.class);
        threadCall = threadClass.getMethod("call", Object.class, Object.class, Object.class, Object.class);

        int failures = 0;
        for (int i = 3; i < args.length; i++) {
            String caseName = args[i];
            System.out.println("=== CASE " + caseName + " ===");
            try {
                runCase(luaRoot, spec, caseName);
                System.out.println("PASS " + caseName);
            } catch (Throwable error) {
                failures++;
                Throwable cause = error;
                while (cause instanceof InvocationTargetException && cause.getCause() != null) {
                    cause = cause.getCause();
                }
                System.out.println("FAIL " + caseName + ": " + cause);
                cause.printStackTrace(System.out);
            }
        }
        System.out.println("CASES=" + (args.length - 3) + " FAILURES=" + failures);
        if (failures > 0) {
            System.exit(1);
        }
    }

    static void runCase(Path luaRoot, Path spec, String caseName) throws Exception {
        Object env = newEnvironment.invoke(platform);
        Object thread = threadCtor.newInstance(System.out, platform, env);
        rawset.invoke(env, "CASE", caseName);
        execString(thread, env, prelude(), "prelude");
        for (String module : MODULES) {
            Path file = luaRoot.resolve(module);
            try (InputStream in = Files.newInputStream(file)) {
                Object closure = compilerLoadis.invoke(null, in, file.toString(), env);
                threadCall.invoke(thread, closure, null, null, null);
            }
        }
        execString(thread, env, Files.readString(spec), spec.toString());
    }

    static String prelude() {
        List<String> lines = new ArrayList<>();
        lines.add("function require(name)");
        lines.add("  local base = string.match(name, '[^/]+$')");
        lines.add("  local value = _G[base]");
        lines.add("  if value == nil then error('module not preloaded: ' .. tostring(name)) end");
        lines.add("  return value");
        lines.add("end");
        return String.join("\n", lines);
    }

    static void execString(Object thread, Object env, String source, String name) throws Exception {
        Object closure = compilerLoadstring.invoke(null, source, name, env);
        threadCall.invoke(thread, closure, null, null, null);
    }
}
