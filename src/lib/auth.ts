import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { oneTimeToken } from "better-auth/plugins/one-time-token";
import { emailOTP } from "better-auth/plugins/email-otp";
import { sendLoginCodeEmail } from "@/lib/login-email";
import { db } from "@/db/client";
import { accounts, sessions, users, verifications } from "@/db/schema";
const socialProviders={...(process.env.GOOGLE_CLIENT_ID&&process.env.GOOGLE_CLIENT_SECRET?{google:{clientId:process.env.GOOGLE_CLIENT_ID,clientSecret:process.env.GOOGLE_CLIENT_SECRET}}:{}),...(process.env.APPLE_CLIENT_ID&&process.env.APPLE_CLIENT_SECRET?{apple:{clientId:process.env.APPLE_CLIENT_ID,clientSecret:process.env.APPLE_CLIENT_SECRET}}:{})};
export const auth=betterAuth({appName:"Alpha Prenota",baseURL:process.env.BETTER_AUTH_URL??process.env.APP_URL??"http://localhost:3000",secret:process.env.BETTER_AUTH_SECRET,database:drizzleAdapter(db,{provider:"pg",schema:{user:users,session:sessions,account:accounts,verification:verifications}}),user:{additionalFields:{phone:{type:"string",required:false,input:true}}},account:{accountLinking:{enabled:true,trustedProviders:["google"]}},emailAndPassword:{enabled:true,minPasswordLength:8},socialProviders,session:{expiresIn:60*60*24*400,updateAge:60*60*24},plugins:[emailOTP({otpLength:6,expiresIn:15*60,allowedAttempts:5,storeOTP:"hashed",async sendVerificationOTP({email,otp,type}){if(type==="sign-in")await sendLoginCodeEmail(email,otp)}}),oneTimeToken({expiresIn:3,disableClientRequest:true,storeToken:"hashed"})],advanced:{database:{generateId:"uuid"},ipAddress:{ipAddressHeaders:["x-real-ip","cf-connecting-ip","x-forwarded-for"]}}});
