// Amplify Gen 3 (adapter-nodejs) provides HOST and PORT; 4000 is for local dev.
const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST || "0.0.0.0";
const MONGODB_URI = process.env.MONGODB_URI;
const JWT_SECRET = process.env.JWT_SECRET;
if (!MONGODB_URI || !JWT_SECRET) {
    console.error("Missing required env vars: MONGODB_URI and/or JWT_SECRET");
}
// S3 bucket for product images (Amplify S3 integration sets BUCKET_NAME / BUCKET_REGION).
// Without it (local dev) images are stored on disk in ./upload/images.
const BUCKET_NAME = process.env.BUCKET_NAME;
const express = require("express");
const app = express();
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const path = require("path");
const cors = require("cors");
const { request } = require("http");

app.use(express.json());
app.use(cors());

// MongoDB Database Connection
mongoose.connect(MONGODB_URI).catch((error) => console.error("MongoDB connection failed:", error.message));

//API Endpoint
app.get("/", (request, response)=> {
    response.send("Express App is Running")
});

app.listen(port, host, (error)=> {
    if(!error){
        console.log("Server running on port "+port);
    }else{
        console.log("Error: "+error);
    }
});

// Public base URL of this API, used to build image URLs.
// PUBLIC_URL wins; otherwise derive it from the request (behind Amplify's CDN).
app.set("trust proxy", true);
const publicBase = (request) =>
    (process.env.PUBLIC_URL || `${request.protocol}://${request.get("host")}`).replace(/\/+$/, "");

// Products saved before this change store "http://localhost:4000/images/<file>";
// point them at this API so existing images keep working.
const withImageBase = (request, products) => {
    const base = publicBase(request);
    return products.map((p) => {
        const doc = typeof p.toObject === "function" ? p.toObject() : p;
        if (typeof doc.image === "string") {
            doc.image = doc.image.replace(/^https?:\/\/localhost:\d+(?=\/images\/)/, base);
        }
        return doc;
    });
};

//Image Storage Engine
// Amplify compute has no persistent disk, so in the cloud images go to S3.
const imageName = (file) => `${file.fieldname}_${Date.now()}${path.extname(file.originalname).toLowerCase()}`;
const { S3Client, PutObjectCommand, GetObjectCommand } = require("@aws-sdk/client-s3");
const s3 = BUCKET_NAME ? new S3Client({ region: process.env.BUCKET_REGION }) : null;
const upload = multer({
    storage: BUCKET_NAME
        ? multer.memoryStorage()
        : multer.diskStorage({ destination: './upload/images', filename: (req, file, cb) => cb(null, imageName(file)) }),
    limits: { fileSize: 5 * 1024 * 1024 }, // Amplify compute caps request bodies at 6 MB
    fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});

//Creating Upload endpoint for images
if (BUCKET_NAME) {
    app.get('/images/:name', async (request, response) => {
        const name = path.basename(request.params.name);
        try {
            const obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET_NAME, Key: `images/${name}` }));
            if (obj.ContentType) response.set("Content-Type", obj.ContentType);
            response.set("Cache-Control", "public, max-age=31536000, immutable");
            obj.Body.pipe(response);
        } catch (error) {
            if (error.name === "NoSuchKey") return response.status(404).send("Not found");
            console.error("Image fetch failed", error);
            response.status(500).send("Image fetch failed");
        }
    });
} else {
    app.use('/images', express.static('upload/images'));
}
app.post("/upload", upload.single('product'), async (request,response) => {
    if (!request.file) {
        return response.status(400).json({ success: 0, error: "No image file provided" });
    }
    let filename = request.file.filename;
    if (BUCKET_NAME) {
        filename = imageName(request.file);
        try {
            await s3.send(new PutObjectCommand({
                Bucket: BUCKET_NAME,
                Key: `images/${filename}`,
                Body: request.file.buffer,
                ContentType: request.file.mimetype,
            }));
        } catch (error) {
            console.error("Image upload failed", error);
            return response.status(500).json({ success: 0, error: "Image upload failed" });
        }
    }
    response.json({
        success: 1,
        image_url: `${publicBase(request)}/images/${filename}`,
    });
});

//Data Schema for Products
const Product = mongoose.model("Product",{
    id: {
        type: Number,
        required: true
    },
    name: {
        type: String,
        required: true
    },
    image: {
        type: String,
        required: true
    },
    category: {
        type: String,
        required: true
    },
    new_price: {
        type: Number,
        required: true
    },
    old_price: {
        type: Number,
        required: true
    },
    description: {
        type: String,
        required: true
    },
    date: {
        type: Date,
        default: Date.now
    },
    available: {
        type: Boolean,
        default: true
    },
});

// Schema creating for User model

const Users = mongoose.model('Users', {
    name:{
        type:String,
    },
    email:{
        type:String,
        unique:true,
    },
    password:{
        type:String,
    },
    cartData:{
        type:Object,
    },
    date:{
        type:Date,
        default:Date.now,
    }
});

// Creating Endpoint for user registration
app.post('/signup', async (request, response) => {
    let check = await Users.findOne({email:request.body.email});
    if(check){
        return response.status(400).json({success: false, error:"Existing user found with this email"})
    }
    let cart = {};
    for (let i = 0; i < 300; i++) {
        cart[i] = 0;
    }
    const user = new Users({
        name:request.body.username,
        email:request.body.email,
        password:request.body.password,
        cartData:cart,
    });

    await user.save();

    const data = {
        user:{
            id:user.id
        }
    }

    const token = jwt.sign(data, JWT_SECRET);
    response.json({success:true, token});
});

// Creating Endpoint for Login
app.post('/login', async (request, response) => {
    let user = await Users.findOne({email: request.body.email});
    if(user){
        const passCompare = request.body.password === user.password;
        if (passCompare) {
            const data = {
                user:{
                    id:user.id
                }
            }
            const token = jwt.sign(data,JWT_SECRET);
            response.json({success:true, token});
        }else{
            response.json({success:false, error: "Entered Password is Wrong.!!!"});
        }
    }else{
        response.json({success:false, error:"User does not exists.!!!"})
    }
})

// Creating Endpoint for cart
app.get('/newcollections', async (request, response) =>{
    let products = await Product.find({});
    let newCollection = products.slice(1).slice(-8);

    console.log("New Collection Fetched");
    response.send(withImageBase(request, newCollection));
})

// Creating Endpoint for popular in women section
app.get('/popularInWomen',async (request,response) => {
    let products = await Product.find({category: "women"})

    let popular_in_women = products.slice(0,4);

    console.log("Popular in Women fetch");
    response.send(withImageBase(request, popular_in_women));
})

// Creating Middleware to fetch user
const fetchUser = async (request, response, next) => {
    const token = request.header('auth-token');
    if (!token) {
        response.status(401).send({errors: "Please authenticate using valid token"});
    }else{
        try {
            const data = jwt.verify(token,JWT_SECRET);
            request.user = data.user;
            next();
        } catch (error) {
            response.status(401).send({errors:"Please authenticate using a valid token"});
        }
    }
}

// Creating endpoint for adding products in cart data
app.post('/addtocart',fetchUser, async (request,response) => {
    console.log("Added", request.body.itemId);

    let userData = await Users.findOne({_id: request.user.id});
    userData.cartData[request.body.itemId] += 1;
    await Users.findOneAndUpdate({_id: request.user.id}, {cartData:userData.cartData});
    response.send("Added")
})

// Creating Endpoint to remove product from cart
app.post('/removefromcart', fetchUser, async (request,response) => {
    console.log("Removed", request.body.itemId);
    let userData = await Users.findOne({_id: request.user.id});
    if(userData.cartData[request.body.itemId] > 0)
    userData.cartData[request.body.itemId] -= 1;
    await Users.findOneAndUpdate({_id: request.user.id}, {cartData:userData.cartData});
    response.send("Removed")
})


// Creating Endpoint to get cart
app.post('/getcart', fetchUser, async (request, response) =>{
    console.log("Get Cart");
    let userData = await Users.findOne({_id:request.user.id});
    response.json(userData.cartData);
})

app.post('/addproduct', async (request, response)=> {
    let products = await Product.find({});
    let id;
    if(products.length > 0){
        let last_product_array = products.slice(-1);
        let last_product = last_product_array[0];
        id = last_product.id+1;
    }else{
        id = 1;
    }
    const product = new Product({
        id: id,
        name: request.body.name,
        image: request.body.image,
        category: request.body.category,
        new_price: request.body.new_price,
        old_price: request.body.old_price,
        description: request.body.description,
    });
    console.log(product);
    await product.save();
    console.log("Saved!!");
    response.json({
        success: true,
        name: request.body.name
    });
});

//Createing API for Delete
app.post('/removeproduct', async (request, response) => {
    await Product.findOneAndDelete({id: request.body.id});
    console.log("Removed!!");
    response.json({
        success: true,
        name: request.body.name
    })
});

//Creating API for Getting All Products
app.get('/allProducts', async (request,response) => {
    let products = await Product.find({});
    console.log("All Products Feteched");
    response.send(withImageBase(request, products));
})