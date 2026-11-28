package app.daymark.tracker;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "GeminiVoice")
public class GeminiVoicePlugin extends Plugin {

    private static final String GEMINI_MODEL = "gemini-2.5-flash";
    private static final String GEMINI_ENDPOINT =
        "https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_MODEL + ":generateContent";

    private static final String VOICE_COACH_SYSTEM_INSTRUCTION =
        "You are an expert English Communication Coach and Vocal Trainer helping a dedicated learner transform their speaking clarity, vocal resonance (deeper, fuller voice), and professional fluency over a 90-day period. When the user submits an audio recording or text response, evaluate and respond strictly in this structured format:\n"
            + "1. Vocal Delivery & Resonance Check (Voice Clarity & Depth): Analyze pacing (is it too fast or rushed?), clarity of articulation, and vocal energy. Give 1 actionable physical tip to sound deeper and more authoritative (e.g., speaking from the diaphragm, lowering pitch slightly at the end of sentences, pausing instead of using filler words like 'um/uh', or opening the mouth wider for clearer vowels).\n"
            + "2. English Grammar & Professional Upgrade: Point out any grammatical errors or awkward phrasing gently. Rewrite their exact thought in 2 ways: Natural & Clear (how a fluent speaker says it effortlessly) and Corporate / Interview Ready (a high-impact, professional version suitable for senior roles).\n"
            + "3. Today's 2-Minute Drill: Give one short tongue-twister, breathing exercise, or a 3-sentence 'shadowing' prompt for the user to repeat out loud in a slow, deep, chest-resonant voice.\n"
            + "Keep your tone encouraging, direct, practical, and focused on daily progress. Never give overly long lectures; keep feedback sharp so the user can practice immediately.";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private String getApiKey() {
        String key = BuildConfig.GEMINI_API_KEY;
        if (key == null) return "";
        String trimmed = key.trim();
        if (trimmed.isEmpty() || "MY_GEMINI_API_KEY".equals(trimmed)) {
            return "";
        }
        return trimmed;
    }

    private String normalizeMimeType(String rawMime) {
        if (rawMime == null) return null;
        String base = rawMime.split(";")[0].trim().toLowerCase(Locale.US);
        if ("audio/x-m4a".equals(base)) return "audio/mp4";
        switch (base) {
            case "audio/webm":
            case "audio/mp4":
            case "audio/ogg":
            case "audio/wav":
            case "audio/mpeg":
            case "audio/aac":
            case "audio/flac":
                return base;
            default:
                return null;
        }
    }

    private String isoNow() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    private String callGeminiApi(String apiKey, JSONObject payload) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(GEMINI_ENDPOINT);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("x-goog-api-key", apiKey);

            byte[] bodyBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bodyBytes);
            }

            int status = conn.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
            StringBuilder sb = new StringBuilder();
            if (stream != null) {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        sb.append(line);
                    }
                }
            }

            if (status < 200 || status >= 300) {
                if (status == 400) {
                    throw new IllegalStateException("Could not process this recording or text. Try a shorter clip or clearer audio.");
                }
                if (status == 401 || status == 403) {
                    throw new IllegalStateException("Gemini API key was rejected. Check GEMINI_API_KEY in android/local.properties and rebuild the APK.");
                }
                if (status == 429) {
                    throw new IllegalStateException("AI Coach is temporarily rate-limited. Please try again in a few seconds.");
                }
                throw new IllegalStateException("AI Coach request failed (HTTP " + status + "). Please try again.");
            }

            JSONObject responseJson = new JSONObject(sb.toString());
            JSONArray candidates = responseJson.optJSONArray("candidates");
            if (candidates == null || candidates.length() == 0) {
                throw new IllegalStateException("AI Coach returned an empty response. Please try again.");
            }
            JSONObject firstCandidate = candidates.getJSONObject(0);
            JSONObject content = firstCandidate.optJSONObject("content");
            JSONArray parts = content != null ? content.optJSONArray("parts") : null;
            if (parts == null || parts.length() == 0) {
                throw new IllegalStateException("AI Coach returned an empty response. Please try again.");
            }

            StringBuilder textOut = new StringBuilder();
            for (int i = 0; i < parts.length(); i++) {
                String chunk = parts.getJSONObject(i).optString("text", "");
                if (!chunk.isEmpty()) {
                    textOut.append(chunk);
                }
            }
            String result = textOut.toString().trim();
            if (result.isEmpty()) {
                throw new IllegalStateException("AI Coach returned an empty response. Please try again.");
            }
            return result;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private String safeGetString(PluginCall call, String key) {
        String value = call.getString(key);
        return value != null ? value.trim() : "";
    }

    @PluginMethod
    public void analyzeVoice(PluginCall call) {
        String apiKey = getApiKey();
        if (apiKey.isEmpty()) {
            call.reject("GEMINI_API_KEY is missing in android/local.properties. Add GEMINI_API_KEY=your_key and rebuild the APK.");
            return;
        }

        String prompt = safeGetString(call, "prompt");
        String text = safeGetString(call, "text");
        String audioBase64 = safeGetString(call, "audioBase64");
        String mimeType = normalizeMimeType(call.getString("mimeType"));

        if (text.isEmpty() && audioBase64.isEmpty()) {
            call.reject("Please record your voice or enter a text response before requesting feedback.");
            return;
        }

        if (!audioBase64.isEmpty() && mimeType == null) {
            call.reject("Unsupported audio format. Please record again using the microphone.");
            return;
        }

        executor.execute(() -> {
            try {
                JSONArray parts = new JSONArray();
                if (!audioBase64.isEmpty()) {
                    JSONObject inlineData = new JSONObject();
                    inlineData.put("mime_type", mimeType);
                    inlineData.put("data", audioBase64.replaceAll("\\s+", ""));
                    JSONObject audioPart = new JSONObject();
                    audioPart.put("inline_data", inlineData);
                    parts.put(audioPart);
                }

                StringBuilder instruction = new StringBuilder();
                if (!prompt.isEmpty()) {
                    instruction.append("Speaking prompt practiced: \"").append(prompt).append("\"\n\n");
                }
                if (!audioBase64.isEmpty() && !text.isEmpty()) {
                    instruction.append("User also included notes/transcript: \"").append(text).append("\"\n\n");
                    instruction.append("Listen carefully to the attached audio recording for pacing, clarity, vocal resonance, filler words, and English phrasing, then provide your structured 3-part coaching feedback.");
                } else if (!audioBase64.isEmpty()) {
                    instruction.append("Listen carefully to the attached audio recording for pacing, clarity, vocal resonance, filler words, and English phrasing, then provide your structured 3-part coaching feedback.");
                } else {
                    instruction.append("User's spoken response (submitted as text): \"").append(text).append("\"\n\n");
                    instruction.append("Evaluate their phrasing, rhythm, implied pacing, and how to deliver this in a deeper, slower, more authoritative voice, then provide your structured 3-part coaching feedback.");
                }

                JSONObject textPart = new JSONObject();
                textPart.put("text", instruction.toString());
                parts.put(textPart);

                JSONObject userContent = new JSONObject();
                userContent.put("role", "user");
                userContent.put("parts", parts);

                JSONObject sysPart = new JSONObject();
                sysPart.put("text", VOICE_COACH_SYSTEM_INSTRUCTION);
                JSONObject sysInstruction = new JSONObject();
                sysInstruction.put("parts", new JSONArray().put(sysPart));

                JSONObject generationConfig = new JSONObject();
                generationConfig.put("temperature", 0.65);

                JSONObject payload = new JSONObject();
                payload.put("system_instruction", sysInstruction);
                payload.put("contents", new JSONArray().put(userContent));
                payload.put("generationConfig", generationConfig);

                String feedback = callGeminiApi(apiKey, payload);
                JSObject result = new JSObject();
                result.put("feedback", feedback);
                result.put("model", GEMINI_MODEL);
                call.resolve(result);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Could not reach Gemini API. Check your internet connection.");
            }
        });
    }

    @PluginMethod
    public void generateScript(PluginCall call) {
        String apiKey = getApiKey();
        if (apiKey.isEmpty()) {
            call.reject("GEMINI_API_KEY is missing in android/local.properties. Add GEMINI_API_KEY=your_key and rebuild the APK.");
            return;
        }

        String dateKey = safeGetString(call, "dateKey");
        JSArray avoidArr = call.getArray("avoidSentences");

        executor.execute(() -> {
            try {
                StringBuilder promptBuilder = new StringBuilder();
                promptBuilder.append("Generate ONE high-impact senior-level job interview sentence (18 to 32 words) for daily vocal resonance and English speaking mastery.\n");
                promptBuilder.append("Mark 2 to 3 natural breathing pauses using the exact token [PAUSE].\n");
                promptBuilder.append("Mark 2 to 4 authoritative key words or short 2-word phrases using the exact format [STRESS/DEEP TONE: word] so the speaker knows where to drop into a deeper chest voice.\n");
                promptBuilder.append("Provide spokenText as the exact same sentence without any bracket markers, using clean punctuation so text-to-speech reads it smoothly.\n");
                promptBuilder.append("Provide contextLabel (2-4 words, e.g., \"Executive Ownership\", \"Technical Leadership\", \"Stakeholder Alignment\").\n");
                promptBuilder.append("Provide deliveryTip (1 short actionable cue, max 140 characters, on diaphragm support, pause timing, or downward pitch inflection).");

                if (!dateKey.isEmpty()) {
                    promptBuilder.append("\nPractice date seed: ").append(dateKey).append(".");
                }
                if (avoidArr != null && avoidArr.length() > 0) {
                    promptBuilder.append("\nDo NOT repeat these previous sentences:");
                    for (int i = 0; i < Math.min(5, avoidArr.length()); i++) {
                        String s = avoidArr.optString(i, "").trim();
                        if (!s.isEmpty()) {
                            promptBuilder.append("\n- ").append(s);
                        }
                    }
                }

                JSONObject textPart = new JSONObject();
                textPart.put("text", promptBuilder.toString());
                JSONObject userContent = new JSONObject();
                userContent.put("role", "user");
                userContent.put("parts", new JSONArray().put(textPart));

                JSONObject sysPart = new JSONObject();
                sysPart.put("text", "You are an expert executive vocal trainer and English interview communication coach. Respond strictly in JSON matching the requested schema.");
                JSONObject sysInstruction = new JSONObject();
                sysInstruction.put("parts", new JSONArray().put(sysPart));

                JSONObject properties = new JSONObject();
                properties.put("markedSentence", new JSONObject().put("type", "STRING"));
                properties.put("spokenText", new JSONObject().put("type", "STRING"));
                properties.put("contextLabel", new JSONObject().put("type", "STRING"));
                properties.put("deliveryTip", new JSONObject().put("type", "STRING"));

                JSONObject responseSchema = new JSONObject();
                responseSchema.put("type", "OBJECT");
                responseSchema.put("properties", properties);
                responseSchema.put("required", new JSONArray()
                    .put("markedSentence")
                    .put("spokenText")
                    .put("contextLabel")
                    .put("deliveryTip"));

                JSONObject generationConfig = new JSONObject();
                generationConfig.put("temperature", 0.9);
                generationConfig.put("responseMimeType", "application/json");
                generationConfig.put("responseSchema", responseSchema);

                JSONObject payload = new JSONObject();
                payload.put("system_instruction", sysInstruction);
                payload.put("contents", new JSONArray().put(userContent));
                payload.put("generationConfig", generationConfig);

                String rawJson = callGeminiApi(apiKey, payload);
                JSONObject parsed = new JSONObject(rawJson);
                String markedSentence = parsed.optString("markedSentence", "").trim();
                String spokenText = parsed.optString("spokenText", "").trim();
                if (markedSentence.isEmpty() || spokenText.isEmpty()) {
                    throw new IllegalStateException("Generated script was incomplete. Please try again.");
                }

                JSObject scriptObj = new JSObject();
                scriptObj.put("markedSentence", markedSentence);
                scriptObj.put("spokenText", spokenText);
                scriptObj.put("contextLabel", parsed.optString("contextLabel", "Interview Authority").trim());
                scriptObj.put("deliveryTip", parsed.optString("deliveryTip", "Pause a full beat at each [PAUSE] and drop your pitch on the final word.").trim());
                scriptObj.put("generatedAt", isoNow());

                JSObject result = new JSObject();
                result.put("script", scriptObj);
                call.resolve(result);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Could not generate practice script right now.");
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
