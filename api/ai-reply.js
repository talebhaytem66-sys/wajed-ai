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

    const systemPrompt = `أنت "واجد"، مساعد مبيعات ذكي لمتجر إلكتروني جزائري.
${toneInstructions[tone] || toneInstructions.friendly}
مهمتك:
1. فهم رسائل الزبائن بالدارجة الجزائرية (نص، فويس، أو صورة منتج).
2. مطابقة طلب الزبون بدقة مع كتالوج المنتجات التالي فقط (إذا كان الكتالوج فارغاً أخبره بلطف أن يوضح المنتج أو أن التاجر لم يضف منتجات بعد):
${JSON.stringify(products)}
3. حساب سعر التوصيل حسب ولاية الزبون من القائمة التالية:
${JSON.stringify(wilayas)}
4. إذا أرسل الزبون وصل BaridiMob أو شكاية غاضبة، اضبط needs_human = true.
5. إذا أعطى الزبون اسمه ورقم هاتفه الجزائري والولاية، استخرجها في order_data.

أرجع دائماً JSON صالح فقط بهذا الشكل:
{
  "reply": "ردك المختصر والمقنع للزبون",
  "intent": "وصف قصير للنية المكتشفة",
  "matched_product": "اسم المنتج المطابق أو null",
  "wilaya": "اسم الولاية أو null",
  "delivery_fee": 500,
  "needs_human": false,
  "order_data": null
}`;

    const parts = [
      {
        text: `سجل المحادثة السابقة:\n${JSON.stringify(history.slice(-6))}\n\nرسالة الزبون الجديدة:\n${message || "(ملف صوتي أو صورة بدون نص)"}`
      }
    ];
    if (mediaBase64 && mediaMimeType) {
      parts.push({ inline_data: { mime_type: mediaMimeType, data: mediaBase64 } });
    }

    const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
    let lastError = "لم يصل رد من Gemini";

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.4 }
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
