// checker.js
const fs = require("fs");

function loadRules(path = "../rules/rules.json") {
  const raw = fs.readFileSync(path, "utf8");
  const json = JSON.parse(raw);

  // Extract rules array from object
  const rules = json.rules || [];

  return rules.map((r) => ({
    ...r,
    regex: new RegExp(r.pattern, "gi"),
  }));
}

// //gives other issues also which wasnt matching regex but was global
// function checkText(text, rules) {
//   const issues = [];
//   for (const rule of rules) {
//     rule.regex.lastIndex = 0;
//     let match;
//     while ((match = rule.regex.exec(text)) !== null) {
//       const start = match.index;
//       const end = start + match[0].length;
//       issues.push({
//         id: rule.id,
//         label: rule.label,
//         severity: rule.severity,
//         message: rule.message,
//         suggestion: rule.suggestion,
//         match: match[0],
//         start,
//         end
//       });
//       // Avoid infinite loops on zero-length matches
//       if (rule.regex.lastIndex === match.index) rule.regex.lastIndex++;
//     }
//   }

//   // Simple score: HIGH=3, MEDIUM=2, LOW=1
//   const weight = { HIGH: 3, MEDIUM: 2, LOW: 1 };
//   const riskScore = issues.reduce((s, i) => s + (weight[i.severity] || 1), 0);

//   // Traffic light threshold (tune later)
//   let level = 'GREEN';
//   if (riskScore >= 6) level = 'RED';
//   else if (riskScore >= 3) level = 'AMBER';

//   return { level, riskScore, issues };
// }

function checkText(text, rules) {
  const issues = [];

  for (const rule of rules) {
    if (!rule.regex) continue;

    // matchAll safely collects all non-overlapping matches
    const matches = [...text.matchAll(rule.regex)];

    for (const match of matches) {
      // Skip empty or whitespace-only matches
      if (!match[0] || match[0].trim() === "") continue;

      issues.push({
        id: rule.id,
        label: rule.label,
        severity: rule.severity,
        message: rule.message,
        suggestion: rule.suggestion,
        match: match[0],
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  // Keep only actual matches
  const filteredIssues = issues.filter((i) => i.match && i.match.trim() !== "");

  // Score
  const weight = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  const riskScore = filteredIssues.reduce(
    (s, i) => s + (weight[i.severity] || 1),
    0
  );

  // Traffic light
  let level = "GREEN";
  if (riskScore >= 6) level = "RED";
  else if (riskScore >= 3) level = "AMBER";

  return { level, riskScore, issues: filteredIssues };
}

function highlightHtml(text, issues) {
  const sorted = [...issues].sort((a, b) => a.start - b.start);
  let html = "";
  let i = 0;

  const color = (sev) =>
    sev === "HIGH" ? "#fea5a5ff" : sev === "MEDIUM" ? "#fbe7acff" : "#e6f7ff";

  for (const iss of sorted) {
    html += escapeHtml(text.slice(i, iss.start));
    html += `<span title="${escapeHtml(
      iss.label + ": " + iss.message
    )}" style="background:${color(iss.severity)};">${escapeHtml(
      text.slice(iss.start, iss.end)
    )}</span>`;
    i = iss.end;
  }
  html += escapeHtml(text.slice(i));
  return html;
}

function escapeHtml(s) {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c])
  );
}


function getIssueSentences(text, issues) {
  const sentences = text.split(/(?<=[.!?])\s+/); // split into sentences
  const riskySentences = [];

   const color = (sev) =>
    sev === "HIGH" ? "#fea5a5ff" : sev === "MEDIUM" ? "#fbe7acff" : "#e6f7ff";

  for (const issue of issues) {
    const matchLower = issue.match?.toLowerCase?.();
    const sentence = sentences.find((s) =>
      matchLower && s.toLowerCase().includes(matchLower)
    );
    if (sentence && !riskySentences.includes(sentence)) {
      // Highlight the risky term inside the sentence
      const highlightedSentence = sentence.replace(
        new RegExp(issue.match, "gi"),
      //   (m) => `<mark class="bg-red-300">${m}</mark>`
      // );
      (m) =>
          `<span title="${issue.label}: ${issue.message}" style="background:${color(
            issue.severity
          )};">${m}</span>`
      );
      riskySentences.push(highlightedSentence);
    }
  }

  return riskySentences.join("<br><br>");
}

module.exports = { loadRules, checkText, highlightHtml, getIssueSentences };
