export const groqConfig = {
  baseURL: "https://api.groq.com/openai/v1",
  modelName: "llama3-8b-8192", // Low latency model for poor offline edge connections
};

export async function queryGroq(messages, temperature = 0.2) {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GROQ_API_KEY environment variable is required.");
  }

  const response = await fetch(`${groqConfig.baseURL}/chat/completions`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: groqConfig.modelName,
      messages,
      temperature,
      max_tokens: 1024,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    const err = new Error(`Groq API failure: ${response.status} - ${errorText}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Groq API returned an empty response.");
  }
  return content;
}
