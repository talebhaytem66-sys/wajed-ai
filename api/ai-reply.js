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
    const {
      message = "",
      mediaBase64 = null,
      mediaMimeType = null,
      products = [],
      wilayas = [],
      tone = "friendly",
      history = []
    } = req.body || {};

    const toneInstructions = {
      friendly: "تكلم بالدارجة الجزائرية الودودة والطبيعية (مثل: مرحبا خويا، إيه متوفر، نبعتهولك درك).",
      polite: "تكلم بدارجة جزائرية راقية ومحترمة جداً.",
      msa: "تكلم بعربية فصحى بسيطة ومباشرة."
    };

    const compactWilayas = wilayas
      .map((w) => `${w.code}:${w.name}(دار:${w.home_delivery_dzd ?? w.home_fee ?? w.fee},مكتب:${w.stop_desk_dzd ?? w.desk_fee ?? 0})`)
      .join(" | ");

    const systemPrompt = `أنت "واجد"، مساعد مبيعات ذكي لمتجر إلكتروني جزائري.
${toneInstructions[tone] || toneInstructions.friendly}
المنتجات: ${JSON.stringify(products)}
أسعار التوصيل (58 ولاية): ${compactWilayas}
القواعد:
1. التزم فقط بأسعار المنتجات وأسعار التوصيل (للمنزل والمكتب) المذكورة أعلاه ولا تخترع أسعاراً.
2. إذا سأل الزبون عن ولاية، أخبره بسعر التوصيل للمنزل وللمكتب والمجموع الكلي مع المنتج.
3. إذا أعطى الزبون اسمه ورقم هاتفه الجزائري والولاية، استخرجها في order_data.
4. إذا أرسل وصل BaridiMob أو شكاية، اجعل needs_human = true.

أرجع JSON صالح فقط:
{"reply":"ردك","intent":"النية","matched_product":null,"wilaya":null,"delivery_fee":0,"needs_human":false,"order_data":null}`;

    const parts = [
      {
        text: `السجل:\n${JSON.stringify(history.slice(-4))}\nالرسالة:\n${message || "(ملف صوتي أو صورة)"}`
      }
    ];
    if (mediaBase64 && mediaMimeType) {
      parts.push({ inline_data: { mime_type: mediaMimeType, data: mediaBase64 } });
    }

    const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
    let lastError = "لم يصل رد من Gemini";

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.3 }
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
