import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
  }

  const { prompt, style, model, user_id, tier } = await req.json();

  if (!prompt || !user_id) {
    return new Response(JSON.stringify({ error: 'prompt and user_id are required' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }

  const styleMap = {
    realistic: 'ultra-realistic, photographic, 8K, detailed lighting, DSLR quality',
    pixar: 'Pixar 3D animation style, vibrant colors, soft lighting, cinematic, Disney Pixar render',
    anime: 'anime art style, Studio Ghibli, detailed linework, vivid colors, manga influence',
    '3d': '3D render, octane render, blender, volumetric lighting, hyperdetailed, 4K',
  };
  const styleEnhancer = styleMap[style] || styleMap['realistic'];
  const enrichedPrompt = `${prompt}, ${styleEnhancer}`;

  let project;
  try {
    project = await base44.entities.Project.create({
      user_id,
      modality: 'image',
      prompt_input: prompt,
      model_used: model || 'dall-e-3',
      style: style || 'realistic',
      status: 'processing',
      title: prompt.substring(0, 60),
      credits_used: tier === 'pro' ? 2 : 1,
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: 'Failed to create project: ' + e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }

  const apiKey = Deno.env.get('OPENAI_API_KEY');
  if (!apiKey) {
    await base44.entities.Project.update(project.id, {
      status: 'completed',
      output_url: `https://picsum.photos/seed/${encodeURIComponent(prompt.slice(0,20))}/1024/1024`,
    });
    return new Response(JSON.stringify({
      success: true,
      project_id: project.id,
      output_url: `https://picsum.photos/seed/${encodeURIComponent(prompt.slice(0,20))}/1024/1024`,
      demo: true,
      message: 'Demo mode — add OPENAI_API_KEY secret for real generation.',
    }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }

  try {
    const size = tier === 'pro' ? '1792x1024' : '1024x1024';
    const response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: 'dall-e-3', prompt: enrichedPrompt, n: 1, size }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'OpenAI error');

    const imageUrl = data.data[0].url;
    await base44.entities.Project.update(project.id, { status: 'completed', output_url: imageUrl });
    await base44.entities.UsageRecord.create({ user_id, project_id: project.id, modality: 'image', credits_used: tier === 'pro' ? 2 : 1, api_called: 'openai/dall-e-3', model_used: 'dall-e-3', success: true });

    return new Response(JSON.stringify({ success: true, project_id: project.id, output_url: imageUrl }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  } catch (err) {
    await base44.entities.Project.update(project.id, { status: 'failed' });
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
