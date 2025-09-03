const dotenv = require("dotenv");
const { v4: uuidv4 } = require("uuid");
const { GoogleGenerativeAI } = require("@google/generative-ai");
const ComplianceLog = require("../models/ComplianceLog.js");

dotenv.config();
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const normalize = (s = "") => 
      s
        .trim()
        .replace(/\s+/g, " ")
        .replace(/[.,;:!?@#$%^&*()]+$/, "") 
        .toLowerCase();

exports.checkCompliance = async (req, res) => {
  try {
    console.log("Incoming cookies:", req.cookies);
    let userId = req.cookies?.userId;

    if (!userId) {
      userId = uuidv4();
      res.cookie("userId", userId, {
        maxAge: 365 * 24 * 60 * 60 * 1000,
        httpOnly: true,
        secure: false, //set true in prod HTTPS
        sameSite: "Lax",
      });
      console.log(`New userId cookie created: ${userId}`);
    } else {
      console.log(`Existing userId cookie found: ${userId}`);
    }

    const { text } = req.body;
    if (!text || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ error: "Please provide text to check" });
    }

    const normalizedInput = normalize(text);

    // --- Fast path: check existing rewrites ---
    let alreadyRewritten;
    try {
      alreadyRewritten = await ComplianceLog.findOne({
        cookie: userId,
        "issues.rewrites": normalizedInput,
      }).lean();
    } catch (dbErr) {
      console.error("DB lookup error:", dbErr);
    }

    if (alreadyRewritten) {
      return res.json({
        // input: text,
        message:
          "This has been previously suggested as an alternative.",
      });
    }

    // --- Fallback scan for old records ---
    try {
      const docs = await ComplianceLog.find(
        { cookie: userId },
        { "issues.rewrites": 1, _id: 0 }
      ).lean();

      for (const doc of docs) {
        for (const issue of doc?.issues || []) {
          for (const r of issue?.rewrites || []) {
            if (normalize(r) === normalizedInput) {
              return res.json({
                // input: text,
                message:
                  "This has been previously suggested as an alternative.",
              });
            }
          }
        }
      }
    } catch (dbErr) {
      console.error("DB fallback scan error:", dbErr);
    }

    let parsed;
    let aiText;
    try {
      const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });
      const prompt = `
You are an Indian Pharma Compliance Validator. 
Evaluate the given text against the **Uniform Code for Pharmaceuticals Marketing Practices (UCPMP 2024)**.  

Input marketing text:
"""${text}"""

### Tasks:
1. Detect compliance issues (if any).  
   - Mark each issue with a short description.  
   - Assign severity: HIGH, MEDIUM, LOW, or NONE.  
   - Explain briefly why it violates UCPMP.  
2. If the text has issues, rewrite it into **compliant alternatives respecting the Uniform Code for Pharmaceuticals Marketing Practices (UCPMP 2024).**
   - Generate 3-5 rewrites per risky sentence.  
   - Style: short, clear, medical-scientific tone (doctor-facing).  
   - Avoid definitive claims ("cures", "guaranteed", "best", "clinically proven"). 
   - Do not mention studies, citations, or references. 
   - **Do not use placeholders like [condition]; instead, generalize carefully (e.g., "for appropriate patients", "when clinically appropriate").**
   - Allow softer neutral phrasing ("may help manage", "some patients experience improvement").  
3. Return your output in valid JSON with this schema:  

{
  "overallLevel": "GREEN | AMBER | RED",
  "issues": [
    {
      "sentence": "...",
      "severity": "HIGH | MEDIUM | LOW",
      "reason": "...",
      "rewrites": ["...", "...", "..."]
    }
  ],
  "compliantSummary": "short rewritten full-text suggestion"
}
    `;

      const responseAI = await model.generateContent(prompt);
      aiText = responseAI?.response?.text?.();

      if (!aiText) throw new Error("Empty AI response");

      const match = aiText.match(/\{[\s\S]*\}/);
      if (match) {
        const clean = match[0].replace(/,\s*([\]}])/g, "$1");
        parsed = JSON.parse(clean);
      } else {
        throw new Error("No valid JSON in AI response");
      }
    } catch (aiErr) {
      console.error("AI error:", aiErr.message || aiErr);
      parsed = { overallLevel: "UNKNOWN", issues: [], compliantSummary: "" };
    }

    // --- Normalize rewrites safely ---
    if (Array.isArray(parsed?.issues)) {
      parsed.issues = parsed.issues.map((issue) => ({
        sentence: issue.sentence || "",
        severity: issue.severity || "NONE",
        reason: issue.reason || "",
        rewrites: Array.isArray(issue.rewrites)
          ? issue.rewrites.map((r) => normalize(r))
          : [],
      }));
    }

    try {
      await ComplianceLog.create({
        cookie: userId,
        input: normalizedInput,
        issues: parsed.issues || [],
      });
    } catch (dbErr) {
      console.error("DB save error:", dbErr);
    }

    res.json({
      input: text,
      compliance: parsed,
      message: "Compliance check completed",
    });
  } catch (err) {
    console.error("Fatal error in checkCompliance:", err);
    res.status(500).json({
      error: "Server error",
      details: err.message,
    });
  }
};

// works perfect (replaced bcoz of optimization)
// const dotenv = require("dotenv");
// const { v4: uuidv4 } = require("uuid");
// const { GoogleGenerativeAI } = require("@google/generative-ai");
// const ComplianceLog = require("../models/ComplianceLog.js");

// dotenv.config();
// const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// // normalize: trim, collapse spaces, lowercase
// const normalize = (s = "") => s.trim().replace(/\s+/g, " ").toLowerCase();

// exports.checkCompliance = async (req, res) => {
//   try {
//     console.log("Incoming cookies:", req.cookies);
//     let userId = req.cookies?.userId;

//     if (!userId) {
//       userId = uuidv4();
//       res.cookie("userId", userId, {
//         maxAge: 365 * 24 * 60 * 60 * 1000,
//         httpOnly: true,
//         secure: false,
//         sameSite: "Lax",
//       });
//       console.log(`New userId cookie created: ${userId}`);
//     } else {
//       console.log(`Existing userId cookie found: ${userId}`);
//     }

//     const { text } = req.body;
//     if (!text) {
//       return res.status(400).json({ error: "Please provide text to check" });
//     }

//     const normalizedInput = normalize(text);

//     // --- Fast path: match against already-normalized rewrites (new records) ---
//     let alreadyRewritten = await ComplianceLog.findOne({
//       cookie: userId,
//       "issues.rewrites": normalizedInput,
//     }).lean();

//     // --- Fallback: retro-compat scan (normalize stored rewrites from old records) ---
//     if (!alreadyRewritten) {
//       const docs = await ComplianceLog.find(
//         { cookie: userId },
//         { "issues.rewrites": 1, _id: 0 }
//       ).lean();

//       let found = false;
//       for (const doc of docs) {
//         for (const issue of doc?.issues || []) {
//           for (const r of issue?.rewrites || []) {
//             if (normalize(r) === normalizedInput) {
//               found = true;
//               break;
//             }
//           }
//           if (found) break;
//         }
//         if (found) break;
//       }

//       if (found) {
//         return res.json({
//           input: text,
//           message:
//             "This wording is suitable and has been previously suggested as an alternative.",
//         });
//       }
//     } else {
//       return res.json({
//         input: text,
//         message:
//           "This wording is suitable and has been previously suggested as an alternative.",
//       });
//     }

//     // --- Otherwise, call Gemini ---
//     const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

//     const prompt = `
// You are an Indian Pharma Compliance Validator.
// Evaluate the given text against the **Uniform Code for Pharmaceuticals Marketing Practices (UCPMP 2024)**.

// Input marketing text:
// """${text}"""

// ### Tasks:
// 1. Detect compliance issues (if any).
//    - Mark each issue with a short description.
//    - Assign severity: HIGH, MEDIUM, LOW, or NONE.
//    - Explain briefly why it violates UCPMP.
// 2. If the text has issues, rewrite it into **compliant alternatives**.
//    - Generate 3-5 rewrites per risky sentence.
//    - Style: short, clear, medical-scientific tone (doctor-facing).
//    - Avoid definitive claims ("cures", "guaranteed", "best", "clinically proven").
//    - Do not mention studies, citations, or references.
//    - Allow softer neutral phrasing ("may help manage", "some patients experience improvement").
// 3. Return your output in valid JSON with this schema:

// {
//   "overallLevel": "GREEN | AMBER | RED",
//   "issues": [
//     {
//       "sentence": "...",
//       "severity": "HIGH | MEDIUM | LOW",
//       "reason": "...",
//       "rewrites": ["...", "...", "..."]
//     }
//   ],
//   "compliantSummary": "short rewritten full-text suggestion"
// }
//     `;

//     const responseAI = await model.generateContent(prompt);
//     let aiText = responseAI.response.text();

//     // robust JSON extraction
//     let parsed;
//     try {
//       const match = aiText.match(/\{[\s\S]*\}/);
//       if (match) {
//         let cleanText = match[0].replace(/,\s*([\]}])/g, "$1");
//         parsed = JSON.parse(cleanText);
//       } else {
//         parsed = { error: "No valid JSON found in AI response", raw: aiText };
//       }
//     } catch {
//       parsed = { error: "Invalid JSON format from AI", raw: aiText };
//     }

//     // normalize rewrites before saving (so future lookups hit the fast path)
//     if (Array.isArray(parsed?.issues)) {
//       parsed.issues = parsed.issues.map((issue) => ({
//         ...issue,
//         rewrites: Array.isArray(issue.rewrites)
//           ? issue.rewrites.map(normalize)
//           : [],
//       }));
//     }

//     // store normalized input + normalized rewrites
//     await ComplianceLog.create({
//       cookie: userId,
//       input: normalizedInput,
//       issues: parsed.issues || [],
//     });

//     res.json({
//       input: text,
//       compliance: parsed,
//       message: "New compliance check completed successfully",
//     });
//   } catch (err) {
//     console.error("Error in checkCompliance:", err);
//     res.status(500).json({ error: "Server error", details: err.message });
//   }
// };

// //it was not matching the prev response with current input
// const dotenv = require("dotenv");
// const { v4: uuidv4 } = require("uuid");
// const { GoogleGenerativeAI } = require("@google/generative-ai");
// const ComplianceLog = require("../models/ComplianceLog.js");

// dotenv.config();

// const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// // ✅ Normalizer helper
// const normalize = (str = "") => str.trim().replace(/\s+/g, " ").toLowerCase();

// exports.checkCompliance = async (req, res) => {
//   try {
//      console.log("Incoming cookies:", req.cookies);
//     let userId = req.cookies?.userId;

//     // If no cookie, create and send one
//     if (!userId) {
//       console.log("No userId found in cookies, creating a new one.");
//       userId = uuidv4();
//       res.cookie("userId", userId, {
//         maxAge: 365 * 24 * 60 * 60 * 1000, // 1 year
//         httpOnly: true,
//         secure: false,
//         sameSite: "Lax",
//       });
//        console.log(`New userId cookie created: ${userId}`);
//     } else {
//       console.log(`Existing userId cookie found: ${userId}`);
//     }

//     const { text } = req.body;
//     if (!text) {
//       return res.status(400).json({ error: "Please provide text to check" });
//     }

//     // ✅ Normalize input
//     const normalizedInput = normalize(text);

//     // // ✅ Check if this text was already returned as a REWRITE earlier
//     // const alreadyRewritten = await ComplianceLog.findOne({
//     //   cookie: userId,
//     //   rewrites: text, // <-- MongoDB will check if `text` is in the rewrites array
//     // });

//         // ✅ Check if this input was already returned as a REWRITE in any issue
//     const alreadyRewritten = await ComplianceLog.findOne({
//   cookie: userId,
//   "issues.rewrites": { $in: [normalizedInput] }
// });

//     if (alreadyRewritten) {
//       return res.json({
//         input: text,
//         message: "This wording is suitable and has been previously suggested as an alternative.",
//       });
//     }

//     // ⬇️ Otherwise, call Gemini
//     const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

//         const prompt = `
// You are an Indian Pharma Compliance Validator.
// Evaluate the given text against the **Uniform Code for Pharmaceuticals Marketing Practices (UCPMP 2024)**.

// Input marketing text:
// """${text}"""

// ### Tasks:
// 1. Detect compliance issues (if any).
//    - Mark each issue with a short description.
//    - Assign severity: HIGH, MEDIUM, LOW, or NONE.
//    - Explain briefly why it violates UCPMP.
// 2. If the text has issues, rewrite it into **compliant alternatives**.
//    - Generate 3-5 rewrites per risky sentence.
//    - Style: short, clear, medical-scientific tone (doctor-facing).
//    - Avoid definitive claims ("cures", "guaranteed", "best", "clinically proven").
//    - Do not mention studies, citations, or references.
//    - Allow softer neutral phrasing ("may help manage", "some patients experience improvement").
// 3. Return your output in valid JSON with this schema:

// {
//   "overallLevel": "GREEN | AMBER | RED",
//   "issues": [
//     {
//       "sentence": "...",
//       "severity": "HIGH | MEDIUM | LOW",
//       "reason": "...",
//       "rewrites": ["...", "...", "..."]
//     }
//   ],
//   "compliantSummary": "short rewritten full-text suggestion"
// }
//     `;

//     const responseAI = await model.generateContent(prompt);
//     let aiText = responseAI.response.text();

//     // let parsed;
//     // try {
//     //   parsed = JSON.parse(aiText);
//     // } catch {
//     //   const match = aiText.match(/\{[\s\S]*\}/);
//     //   parsed = match ? JSON.parse(match[0]) : { error: "Invalid JSON" };
//     // }
//     let parsed;
// try {
//   // Extract the JSON block from AI response
//   const match = aiText.match(/\{[\s\S]*\}/);
//   if (match) {
//     let cleanText = match[0];

//     // Remove trailing commas before } or ]
//     cleanText = cleanText.replace(/,\s*([\]}])/g, "$1");

//     parsed = JSON.parse(cleanText);
//   } else {
//     parsed = { error: "No valid JSON found in AI response", raw: aiText };
//   }
// } catch (err) {
//   console.error("JSON parse failed. Raw AI response:", aiText);
//   parsed = { error: "Invalid JSON format from AI", raw: aiText };
// }

//     // // Extract rewrites array from parsed output
//     // const rewrites = [];
//     // if (parsed.issues && Array.isArray(parsed.issues)) {
//     //   parsed.issues.forEach(issue => {
//     //     if (Array.isArray(issue.rewrites)) {
//     //       rewrites.push(...issue.rewrites);
//     //     }
//     //   });
//     // }
//     // ✅ Normalize rewrites before saving
//     if (parsed.issues && Array.isArray(parsed.issues)) {
//       parsed.issues = parsed.issues.map((issue) => ({
//         ...issue,
//         rewrites: issue.rewrites?.map(normalize) || [],
//       }));
//     }

//     // // ✅ Save into MongoDB
//     // await ComplianceLog.create({
//     //   cookie: userId,
//     //   input: text,
//     //   rewrites,
//     // });

//     // res.json({
//     //   input: text,
//     //   compliance: parsed,
//     //   rewrites,
//     //   message: "New compliance check done",
//     // });
//      // ✅ Save into MongoDB using new schema structure
//     await ComplianceLog.create({
//       cookie: userId,
//       input: normalizedInput,
//       issues: parsed.issues || [], // <-- store full issue objects now
//     });

//     res.json({
//       input: text,
//       compliance: parsed,
//       message: "New compliance check completed successfully",
//     });

//   } catch (err) {
//     console.error("Error in checkCompliance:", err);
//     res.status(500).json({ error: "Server error", details: err.message });
//   }
// };

// // v3 no use of rules.json(everything else same as v2)
// const { GoogleGenerativeAI } = require("@google/generative-ai");
// require("dotenv").config();

// const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// exports.checkCompliance = async (req, res) => {
//   try {
//     const { text } = req.body;
//     if (!text) {
//       return res.status(400).json({ error: "Please provide text to check" });
//     }

//     // Pick Gemini model
//     const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

//     // 👇 Master Prompt: Evaluate + rewrite
//     const prompt = `
// You are an Indian Pharma Compliance Validator.
// Evaluate the given text against the **Uniform Code for Pharmaceuticals Marketing Practices (UCPMP 2024)**.

// Input marketing text:
// """${text}"""

// ### Tasks:
// 1. Detect compliance issues (if any).
//    - Mark each issue with a short description.
//    - Assign severity: HIGH, MEDIUM, LOW, or NONE.
//    - Explain briefly why it violates UCPMP.
// 2. If the text has issues, rewrite it into **compliant alternatives**.
//    - Generate 3-5 rewrites per risky sentence.
//    - Style: short, clear, medical-scientific tone (doctor-facing).
//    - Avoid definitive claims ("cures", "guaranteed", "best", "clinically proven").
//    - Do not mention studies, citations, or references.
//    - Allow softer neutral phrasing ("may help manage", "some patients experience improvement").
// 3. Return your output in valid JSON with this schema:

// {
//   "overallLevel": "GREEN | AMBER | RED",
//   "issues": [
//     {
//       "sentence": "...",
//       "severity": "HIGH | MEDIUM | LOW",
//       "reason": "...",
//       "rewrites": ["...", "...", "..."]
//     }
//   ],
//   "compliantSummary": "short rewritten full-text suggestion"
// }
//     `;

//     const response = await model.generateContent(prompt);
//     let aiText = response.response.text();

//     // Try to parse as JSON
//     let parsed;
//     try {
//       parsed = JSON.parse(aiText);
//     } catch (err) {
//       // In case model outputs extra text, try to extract JSON blob
//       const match = aiText.match(/\{[\s\S]*\}/);
//       if (match) {
//         parsed = JSON.parse(match[0]);
//       } else {
//         throw new Error("AI did not return valid JSON");
//       }
//     }

//     res.json({
//       input: text,
//       compliance: parsed,
//     });
//   } catch (err) {
//     console.error("Error in checkCompliance:", err);
//     res.status(500).json({ error: "Server error", details: err.message });
//   }
// };

// // v2 using ai agent for generating 3 to 5 rewritten (uses rules.json)
// const path = require("path");
// const { loadRules, checkText, highlightHtml, getIssueSentences } = require("../checker/checker.js");
// require("dotenv").config();

// const { GoogleGenerativeAI } = require("@google/generative-ai");
// const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// const rulesPath = path.join(__dirname, "../rules/rules.json");
// const rules = loadRules(rulesPath);

// exports.checkCompliance = async (req, res) => {
//   try {
//     const { text } = req.body;
//     if (!text) {
//       return res.status(400).json({ error: "Please provide text to check" });
//     }

//     // Step 1: Run compliance checker
//     const result = checkText(text, rules);
//     // const highlighted = highlightHtml(text, result.issues);
//     const highlighted = getIssueSentences(text, result.issues);

//     let rewrittenSuggestions = [];

//     // Step 2: Focus only on HIGH + MEDIUM issues
//     const riskyIssues = result.issues.filter(
//       (i) => i.severity === "HIGH" || i.severity === "MEDIUM" || i.severity === "LOW"
//     );

//     if (riskyIssues.length > 0) {
//       const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

//       for (const issue of riskyIssues) {
//         // Find the sentence where the issue occurs
//         const sentence = text
//           .split(/(?<=[.!?])\s+/)
//           .find((s) =>
//             s.toLowerCase().includes(issue.match.toLowerCase?.() || "")
//           );

//         if (!sentence) continue;

//         const prompt = `
// You are a compliance rewriting assistant for Indian Pharma.

// Original risky sentence:
// "${sentence}"

// Detected compliance issue:
// - [${issue.severity}] ${issue.message}. Hint: ${issue.suggestion}

// ⚠️ Rewrite Instructions:
// - Generate **3 to 5 alternative compliant rewrites**.
// - Follow Indian pharma visual-aid style: short, clear, doctor-friendly.
// - Preserve the intended meaning, but remove or soften any risky claims.
// - You may keep neutral comparisons (e.g., "some patients report...", "depending on patient profile...").
// - Avoid definitive or superiority statements (e.g., "better", "more effective", "proven").
// - Do not mention studies, citations, or references.
// - Do not say "clinically proven", "backed by evidence", etc.
// - Return only rewritten sentences (no explanation, no bullet points).
// - One sentence per line.
// `;

//         const response = await model.generateContent(prompt);
//         const rewrites = response.response
//           .text()
//           .split("\n")
//           .map((line) => line.trim())
//           .filter((line) => line.length > 0);

//         // Remove duplicates (case insensitive)
// const uniqueRewrites = [...new Set(rewrites.map(line => line.toLowerCase()))]
//   .map(lowerCaseLine => rewrites.find(line => line.toLowerCase() === lowerCaseLine));

//         rewrittenSuggestions.push({
//           originalSentence: sentence,
//           issue: issue.message,
//           severity: issue.severity,
//           rewrites: uniqueRewrites,
//         });
//       }
//     }

//     res.json({
//       input: text,
//       compliance: result,
//       highlightedHtml: highlighted,
//       rewrittenSuggestions, // <-- new structured output
//     });
//   } catch (err) {
//     console.error("Error in checkCompliance:", err);
//     res.status(500).json({ error: "Server error" });
//   }
// };

// // v1 using ai agent
// const path = require("path");
// const {
//   loadRules,
//   checkText,
//   highlightHtml,
// } = require("../checker/checker.js");
// require("dotenv").config();

// const { GoogleGenerativeAI } = require("@google/generative-ai");

// const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// const rulesPath = path.join(__dirname, "../rules/rules.json");
// const rules = loadRules(rulesPath);

// exports.checkCompliance = async (req, res) => {
//   try {
//     const { text } = req.body;
//     if (!text) {
//       return res.status(400).json({ error: "Please provide text to check" });
//     }

//     // Step 1: Run compliance checker
//     const result = checkText(text, rules);
//     const highlighted = highlightHtml(text, result.issues);

//     let compliantRewrite = null;

//     // Step 2: If issues exist (HIGH/MEDIUM), ask Gemini to rewrite
//     const riskyIssues = result.issues.filter(
//       (i) => i.severity === "HIGH" || i.severity === "MEDIUM"
//     );

//     if (riskyIssues.length > 0) {
//       const prompt = `
// You are a **compliance rewriting assistant**.

// Here is the original text:
// ---
// ${text}
// ---

// Here are the compliance issues detected:
// ${riskyIssues
//   .map((i) => `- [${i.severity}] ${i.message}. Hint: ${i.suggestion}`)
//   .join("\n")}

// ⚠️ Important instructions:
// - Use the above issues and hints only as **context**.
// - Do NOT copy the suggestions word-for-word.
// - Rewrite the text in natural language, keeping meaning intact.
// - Ensure all HIGH and MEDIUM severity issues are eliminated.
// - Keep the rewrite fluent, human-like, and compliant.

// 👉 Return ONLY the improved compliant text (no explanations, no lists).
//       `;

//       const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });
//       const response = await model.generateContent(prompt);
//       compliantRewrite = response.response.text();
//     }

//     res.json({
//       input: text,
//       compliance: result,
//       highlightedHtml: highlighted,
//       rewrittenText: compliantRewrite,
//     });
//   } catch (err) {
//     console.error("Error in checkCompliance:", err);
//     res.status(500).json({ error: "Server error" });
//   }
// };

// // Load rules once (better performance than reloading on every request)
// const rulesPath = path.join(__dirname, "../rules/rules.json");
// const rules = loadRules(rulesPath);

// exports.checkCompliance = async (req, res) => {
//   try {
//     const { text } = req.body;

//     if (!text) {
//       return res.status(400).json({ error: "Please provide text to check" });
//     }

//     // Run compliance check
//     const result = checkText(text, rules);

//     // Add highlighted HTML version
//     const highlighted = highlightHtml(text, result.issues);

//     res.json({
//       input: text,
//       compliance: result,
//       highlightedHtml: highlighted,
//     });
//   } catch (err) {
//     console.error("Error in checkCompliance:", err);
//     res.status(500).json({ error: "Server error" });
//   }
// };
