package com.dafanshu.rolestudio;

import org.junit.Test;
import static org.junit.Assert.*;

public class PromptAgentPolicyTest {
    @Test public void allowsOnlyBoundedOperationsAndAnalysisModels() {
        assertTrue(PromptAgentPolicy.valid("gpt-4.1-mini","test","{}",1024,1));
        assertTrue(PromptAgentPolicy.valid("gpt-4.1-mini","optimize","{}",4096,7));
        assertTrue(PromptAgentPolicy.valid("gpt-4.1-mini","evaluate","{}",2048,8));
        assertFalse(PromptAgentPolicy.valid("gpt-image-2","optimize","{}",1024,2));
        assertFalse(PromptAgentPolicy.valid("GPT-IMAGE-2","test","{}",1024,1));
        assertFalse(PromptAgentPolicy.valid("https://example.org","test","{}",1024,1));
        assertFalse(PromptAgentPolicy.valid("gpt-4.1-mini","generate","{}",4096,2));
        assertFalse(PromptAgentPolicy.valid("gpt-4.1-mini","test","{}",4096,0));
        assertFalse(PromptAgentPolicy.valid("gpt-4.1-mini","optimize","{}",4096,8));
        assertFalse(PromptAgentPolicy.valid("gpt-4.1-mini","evaluate","{}",4096,2));
        assertFalse(PromptAgentPolicy.valid("gpt-4.1-mini","evaluate","{}",100000,3));
        assertFalse(PromptAgentPolicy.valid("gpt-4.1-mini","optimize","x".repeat(100001),4096,2));
    }
}
