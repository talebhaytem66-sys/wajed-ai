export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: "مفتاح GEMINI_API_KEY غير موجود في إعدادات Vercel" });
  }

  try {
    const raw = req.body?.text || req.body?.rawText || "";
    const { imageBase64 = null, imageMimeType = null } = req.body || {};

    const prompt = `استخرج بيانات المنتج من رسالة التاجر الجزائري التالية وأرجع JSON فقط بهذا الشكل:
{"name": "اسم المنتج واضح ومختصر", "price": 3500, "stock": 20, "keywords": ["كلمة1", "كلمة2", "كلمة3"]}
ملاحظة: السعر بالدينار الجزائري كرقم صحيح فقط.
الرسالة: ${raw}`;

    const parts = [{ text: prompt }];
    if (imageBase64 && imageMimeType) {
      parts.push({ inline_data: { mime_type: imageMimeType, data: imageBase64 } });
    }

    const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
    let lastError = "لم يصل رد من Gemini";

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 }
        })
      });

      const data = await response.json();
      if (data?.error?.message) {
        lastError = `${model}: ${data.error.message}`;
        continue;
      }

      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (rawText) {
        const cleanJson = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        return res.status(200).json(JSON.parse(cleanJson));
      }
    }

    return res.status(502).json({ error: lastError });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Internal server error" });
  }
}
