const express = require("express");
const complianceRoutes = require("./routes/complianceRoutes.js");
const cors = require("cors");
require("dotenv").config(); 
const connectDB = require("./config/db");
const cookieParser = require("cookie-parser") ;
const path = require("path");

connectDB();

const app = express();
app.use(express.json());
app.use(cookieParser());  


// app.use(cors());
app.use(cors({
  origin: ["http://localhost:5173", "https://shannon-push-raised-reporter.trycloudflare.com"],  
  credentials: true                 
}));

// app.get("/",(req,res)=>{
//     res.send("Welcome to Mothers Day Backend")
// })
app.use("/api/compliance", complianceRoutes);


// ✅ Serve frontend build
const __dirnamePath = path.resolve(); // root dir of project
app.use(express.static(path.join(__dirnamePath, "../compilance-client/dist")));

app.get(/^\/(?!api).*/, (req, res) => {
  res.sendFile(path.join(__dirnamePath, "../compilance-client/dist", "index.html"));
});



const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
});
