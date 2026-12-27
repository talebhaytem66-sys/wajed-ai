export default async function handler(req, res) {
  // 1. Meta Webhook Verification (GET)
  if (req.method === "GET") {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && token === process.env.META_VERIFY_TOKEN) {
      return res.status(200).send(challenge);
    }
    return res.status(403).send("Forbidden");
  }

  // 2. Incoming Comments & Messages (POST)
  if (req.method === "POST") {
    const body = req.body;
    console.log("Meta Webhook Event:", JSON.stringify(body).slice(0, 500));
    return res.status(200).json({ received: true });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
