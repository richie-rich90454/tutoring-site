let fs=require("fs");
let path=require("path");
let fastify=require("fastify")({logger: false});
require("dotenv").config();
let fetch=(...args)=>import("node-fetch").then(({ default: fetch })=>fetch(...args));
let PORT=3000;
let publicDir=path.join(__dirname, "public");
let DEEPSEEK_API_KEY=process.env.DEEPSEEK_API_KEY;
if (!DEEPSEEK_API_KEY){
    console.error("Please set DEEPSEEK_API_KEY in .env without quotes!");
    process.exit(1);
}
let promptPath=path.join(__dirname, "prompt.txt");
let systemPrompt=fs.readFileSync(promptPath, "utf8").trim();
fastify.register(require("@fastify/static"),{
    root: publicDir,
    prefix: "/",
    setHeaders: (res, filePath)=>{
        let ext=path.extname(filePath).toLowerCase();
        if ([".html", ".css", ".js", ".png", ".jpg", ".jpeg", ".gif", ".svg"].includes(ext)){
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
        }
        else if ([".woff", ".woff2", ".ttf", ".otf", ".eot"].includes(ext)){
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
    }
});
fastify.register(require("@fastify/cors"),{origin: "*"});
fastify.addHook("preValidation", (request, reply, done)=>{
    if (request.method=="POST"&&request.headers["content-type"]?.includes("application/json")){
        if (!request.body||Object.keys(request.body).length==0){
            return reply.status(400).send({ error: "Empty JSON body" });
        }
    }
    done();
});
fastify.get("/", async (request, reply)=>{
    return reply.sendFile("main/index.html");
});
fastify.addHook("onSend", async (request, reply, payload)=>{
    try{
        let contentType=String(reply.getHeader("content-type")||reply.getHeader("Content-Type")||"");
        if (!/text\/html/i.test(contentType)) return payload;
        let inject=`<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin><link rel="preload" href="/NotoSans-VariableFont_wdth,wght.ttf" as="font" type="font/ttf" crossorigin><link rel="preload" href="/EBGaramond-VariableFont_wght.ttf" as="font" type="font/ttf" crossorigin>`;
        if (Buffer.isBuffer(payload)){
            let str=payload.toString("utf8");
            if (/<\/head>/i.test(str)){
                str=str.replace(/<\/head>/i, `${inject}\n</head>`);
                return Buffer.from(str, "utf8");
            }
            return payload;
        }
        if (typeof payload=="string"&&/<\/head>/i.test(payload)){
            return payload.replace(/<\/head>/i, `${inject}\n</head>`);
        }
        return payload;
    }
    catch (err){
        return payload;
    }
});
fastify.post("/chat", async (request, reply)=>{
    let{ message }=request.body||{};
    if (!message||!message.trim()) return reply.status(400).send({ error: "No message provided" });

    try{
        let payload={
            model: "deepseek-chat",
            messages: [
               {role: "system", content: systemPrompt},
               {role: "user", content: message}
            ],
            stream: false
        };
        let response=await fetch("https://api.deepseek.com/chat/completions",{
            method: "POST",
            headers:{
                "Authorization": `Bearer ${DEEPSEEK_API_KEY}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });
        if (!response.ok){
            let errText=await response.text();
            console.error("DeepSeek API error:", errText);
            return reply.status(response.status).send({error: errText});
        }
        let data=await response.json();
        let botReply=data.choices?.[0]?.message?.content||"No reply";
        return reply.send({ reply: botReply });

    }
    catch (err){
        console.error("Server error:", err);
        return reply.status(500).send({ error: "Server error" });
    }
});
fastify.setNotFoundHandler((req, reply)=>reply.code(404).send("404 Not Found"));
fastify.setErrorHandler((err, req, reply)=>{
    console.error(err);
    reply.code(500).send(`Server error: ${err.message}`);
});
fastify.listen({port: PORT, host: "::"}).then(()=>{
    console.log(`Server running at http://localhost:${PORT}`);
}).catch(err=>{
    console.error("Failed to start server:", err);
});