import express from 'express'
import "dotenv/config"
import cors from 'cors'



// import {PrismaClient} from './generated/prisma/index.js'
import {con as sql, dbo as nosql} from './connection/config.js'

const app = express();
const port = process.env.PORT_SQL;


app.use(cors());
app.use(express.json());


sql.connect((err)=>{
  if (err) {
    console.error("SQL Connection Error:", err.message);
  } else {
    console.log("Connected!");
  }
});



// export const prisma = new PrismaClient()

app.listen(port, "localhost", () => {
  console.log(`\n=========================================`);
  console.log(`🚀 ESPORT ANALYTICS SERVER IS RUNNING`);
  console.log(`🌐 TẠI ĐÂY ĐỂ XEM GIAO DIỆN: http://localhost:${port}`);
  console.log(`=========================================\n`);
});