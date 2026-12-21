package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/**
 * Routage des ressources d'Identités : la classe dont le {@code @Path} est le plus long l'emporte, sans repli sur les
 * autres classes. Une méthode {@code /internal/identity/…} d'une classe {@code /v1} serait donc masquée par les classes
 * {@code /v1/internal/identity} (404 sans corps JSON, vu par la recette du 21/12/2026) : aucune méthode ne doit tomber
 * sous le chemin d'une autre classe.
 */
class RoutePrefixTest {
    private static final Pattern CLASS_PATH = Pattern.compile("^@Path\\(\"([^\"]+)\"\\)", Pattern.MULTILINE);
    private static final Pattern METHOD_PATH = Pattern.compile("^\\s+@Path\\(\"([^\"]+)\"\\)", Pattern.MULTILINE);

    record Resource(String file, String path, List<String> methods) {}

    @Test
    void noMethodFallsUnderAnotherResourcePrefix() throws IOException {
        List<Resource> resources = new ArrayList<>();
        try (Stream<Path> files = Files.walk(Path.of("src/main/java/org/linguacap/identity"))) {
            for (Path file : files.filter(path -> path.toString().endsWith(".java")).toList()) {
                String source = Files.readString(file, StandardCharsets.UTF_8);
                Matcher classPath = CLASS_PATH.matcher(source);
                if (!classPath.find()) continue;
                List<String> methods = new ArrayList<>();
                Matcher methodPath = METHOD_PATH.matcher(source);
                while (methodPath.find()) methods.add(methodPath.group(1));
                resources.add(new Resource(file.getFileName().toString(), classPath.group(1), methods));
            }
        }
        List<String> shadowed = new ArrayList<>();
        for (Resource resource : resources) {
            for (String method : resource.methods()) {
                String full = resource.path() + method;
                for (Resource other : resources) {
                    if (other.path().length() > resource.path().length() && full.startsWith(other.path() + "/")) {
                        shadowed.add(resource.file() + " " + full + " (masquée par " + other.file() + " " + other.path() + ")");
                    }
                }
            }
        }
        assertEquals(List.of(), shadowed);
    }
}
