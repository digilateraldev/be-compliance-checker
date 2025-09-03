const mongoose = require("mongoose");

//Configure database connection with mongodb atlas...
const connectDB = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URL);
        console.log(`MothersDay-SERVER Successfully Connected to Mongodb Atlas Database...`);
    } catch (err) {
        console.log(`Mongo server ${err}`);
        console.log(`MothersDay-SERVER Failed to connect to Database...`);

    }
}
module.exports = connectDB;