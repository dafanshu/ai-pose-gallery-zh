package com.dafanshu.rolestudio;

/** Request envelope must be validated independently of the web UI. */
final class PromptAgentPolicy {
    private PromptAgentPolicy() {}
    static boolean valid(String model, String operation, String context, Integer maxTokens, int imageCount) {
        if (model == null || !model.matches("[A-Za-z0-9][-A-Za-z0-9._:]{0,127}") ||
            model.matches("(?i)^(gpt-image|dall-e).*") ||
            context == null || context.length() > 100000 ||
            maxTokens == null || !(maxTokens == 1024 || maxTokens == 2048 || maxTokens == 4096)) return false;
        return "test".equals(operation) && imageCount == 1 ||
            "optimize".equals(operation) && imageCount >= 2 && imageCount <= 7 ||
            "evaluate".equals(operation) && imageCount >= 3 && imageCount <= 8;
    }
}
