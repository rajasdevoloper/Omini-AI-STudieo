import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
  }

  const { messages, mode, model, user_id, tier } = await req.json();

  if (!messages || !user_id) {
    return new Response(JSON.stringify({ error: 'messages and user_id are required' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }

  const systemContent = mode === 'thinking'
    ? `You are Omini AI, a highly advanced AI assistant in deep-reasoning Thinking mode.
You analyze problems thoroughly, think step-by-step, and provide comprehensive answers.
You excel at complex coding, architecture design, business strategy, scientific reasoning, and creative writing.
Format responses clearly with structured sections and code blocks when needed.`
    : `You are Omini AI, a fast and intelligent AI assistant for Omini AI Studio.
Provide concise, accurate, helpful answers. You can code, write, solve problems, and brainstorm ideas.
Be friendly, direct, and add relevant emojis occasionally to feel approachable.`;

  const apiKey = Deno.env.get('OPENAI_API_KEY');
  const lastMsg = messages[messages.length - 1]?.content || '';

  if (!apiKey) {
    const demoReplies = [
      "Hey! I'm Omini AI 🤖 Your super-intelligent creative co-pilot is ready — just add your **OPENAI_API_KEY** in Settings → Secrets to unlock real AI responses!",
      "Demo mode active! I can see your message but need an API key to respond intelligently. Go to **Settings → Secrets** and add `OPENAI_API_KEY` to get started! 🚀",
      "Welcome to Omini AI Studio! Everything is set up and ready. Add your **OpenAI API key** in the Secrets panel to start generating real AI responses. ✨",
    ];
    const reply = demoReplies[Math.floor(Math.random() * demoReplies.length)];

    await base44.entities.Project.create({
      user_id, modality: 'chat', prompt_input: lastMsg,
      model_used: 'demo', status: 'completed',
      title: lastMsg.substring(0, 60), credits_used: 0, output_code: reply,
    });

    return new Response(JSON.stringify({ success: true, reply, demo: true }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }

  try {
    const openaiModel = mode === 'thinking' ? 'gpt-4o' : 'gpt-4o-mini';

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: openaiModel,
        messages: [{ role: 'system', content: systemContent }, ...messages],
        max_tokens: mode === 'thinking' ? 4096 : 1024,
        temperature: mode === 'thinking' ? 0.3 : 0.8,
      }),
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'OpenAI error');

    const reply = data.choices[0].message.content;
    const tokensUsed = data.usage?.total_tokens || 0;

    await base44.entities.Project.create({
      user_id, modality: 'chat', prompt_input: lastMsg,
      model_used: openaiModel, status: 'completed',
      title: lastMsg.substring(0, 60),
      credits_used: mode === 'thinking' ? 0.5 : 0.1,
      output_code: reply,
    });

    await base44.entities.UsageRecord.create({
      user_id, modality: 'chat',
      credits_used: mode === 'thinking' ? 0.5 : 0.1,
      api_called: `openai/${openaiModel}`, model_used: openaiModel, success: true,
    });

    return new Response(JSON.stringify({ success: true, reply, tokens_used: tokensUsed }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
