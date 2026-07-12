import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
  }

  const { text, voice_type, language, emotion, user_id, tier } = await req.json();

  if (!text || !user_id) {
    return new Response(JSON.stringify({ error: 'text and user_id are required' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }

  const voiceMap = {
    male_en: 'pNInz6obpgDQGcFmaJgB',
    female_en: 'EXAVITQu4vr4xnSDxMaL',
    child_en: 'piTKgcLEGmPE4e6mEKli',
    male_ur: 'pNInz6obpgDQGcFmaJgB',
    female_ur: 'EXAVITQu4vr4xnSDxMaL',
    male_ar: 'ErXwobaYiN019PkySvjV',
    female_ar: 'MF3mGyEYCl7XYWbV9V6O',
  };
  const voiceKey = `${voice_type || 'female'}_${language || 'en'}`;
  const voiceId = voiceMap[voiceKey] || voiceMap['female_en'];

  const emotionSettings = {
    happy: { stability: 0.4, similarity_boost: 0.8, style: 0.7 },
    sad: { stability: 0.7, similarity_boost: 0.6, style: 0.3 },
    angry: { stability: 0.3, similarity_boost: 0.9, style: 0.9 },
    storytelling: { stability: 0.6, similarity_boost: 0.75, style: 0.5 },
    neutral: { stability: 0.5, similarity_boost: 0.75, style: 0.5 },
  };
  const voiceSettings = emotionSettings[emotion || 'neutral'];

  let project;
  try {
    project = await base44.entities.Project.create({
      user_id,
      modality: 'voice',
      prompt_input: text,
      model_used: 'elevenlabs-multilingual-v2',
      style: `${voice_type}_${language}_${emotion}`,
      status: 'processing',
      title: text.substring(0, 60),
      credits_used: 1,
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: 'Failed to create project: ' + e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }

  const apiKey = Deno.env.get('ELEVENLABS_API_KEY');
  if (!apiKey) {
    await base44.entities.Project.update(project.id, { status: 'completed', output_url: '' });
    return new Response(JSON.stringify({
      success: true, project_id: project.id, demo: true,
      message: 'Demo mode — add ELEVENLABS_API_KEY secret for real voice synthesis.',
      audio_url: null,
    }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }

  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'xi-api-key': apiKey, Accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2', voice_settings: voiceSettings }),
    });

    if (!response.ok) throw new Error(await response.text());

    const audioBuffer = await response.arrayBuffer();
    const audioBytes = new Uint8Array(audioBuffer);
    let binary = '';
    for (let i = 0; i < audioBytes.byteLength; i++) binary += String.fromCharCode(audioBytes[i]);
    const audioBase64 = btoa(binary);

    await base44.entities.Project.update(project.id, { status: 'completed', output_url: `data:audio/mpeg;base64,${audioBase64}` });
    await base44.entities.UsageRecord.create({ user_id, project_id: project.id, modality: 'voice', credits_used: 1, api_called: 'elevenlabs/multilingual-v2', model_used: 'elevenlabs', success: true });

    return new Response(JSON.stringify({ success: true, project_id: project.id, audio_base64: audioBase64 }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  } catch (err) {
    await base44.entities.Project.update(project.id, { status: 'failed' });
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
