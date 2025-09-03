const mongoose = require("mongoose") ;

// const complianceLogSchema = new mongoose.Schema(
//   {
//     cookie: {
//       type: String,
//       required: true,
//       index: true, // useful for quick lookups
//     },
//     input: {
//       type: String,
//       required: true,
//     },
//     rewrites: [
//       {
//         type: String,
//         required: true,
//       },
//     ],
//   },
//   { timestamps: true }
// );


const complianceLogSchema = new mongoose.Schema(
  {
    cookie: {
      type: String,
      required: true,
      index: true, // for quick lookups
    },
    input: {
      type: String,
      required: true,
    },
    issues: [
      {
        sentence: {
          type: String,
          required: true,
        },
        severity: {
          type: String,
          required: true,
        },
        reason: {
          type: String,
          required: true,
        },
        rewrites: [
          {
            type: String,
            required: true,
          },
        ],
      },
    ],
  },
  { timestamps: true }
);



module.exports = mongoose.model("ComplianceLog", complianceLogSchema);


