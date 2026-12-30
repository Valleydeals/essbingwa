
import { neon } from "@neondatabase/serverless";

export default async (request) => {
    if (request.method !== "GET") {
        return new Response(
            JSON.stringify({
                success: false,
                message: "Method not allowed"
            }),
            {
                status: 405,
                headers: {
                    "Content-Type": "application/json"
                }
            }
        );
    }

    try {
        const databaseUrl = process.env.DATABASE_URL;

        if (!databaseUrl) {
            throw new Error("Database configuration is missing");
        }

        const sql = neon(databaseUrl);

        const result = await sql`
            SELECT
                NOW() AS server_time,
                current_database() AS database_name
        `;

        return new Response(
            JSON.stringify({
                success: true,
                message: "Neon database connected successfully",
                database: result[0].database_name,
                server_time: result[0].server_time
            }),
            {
                status: 200,
                headers: {
                    "Content-Type": "application/json",
                    "Cache-Control": "no-store"
                }
            }
        );

    } catch (error) {
        console.error("Database connection failed:", error.message);

        return new Response(
            JSON.stringify({
                success: false,
                message: "Database connection failed. Check server configuration."
            }),
            {
                status: 500,
                headers: {
                    "Content-Type": "application/json",
                    "Cache-Control": "no-store"
                }
            }
        );
    }
};
