
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routes import products
from app.routes import auth
from app.routes import vendors
from app.routes import admin
from app.routes import cart
from app.routes import orders
from app.routes import refunds
from app.routes import payments
from app.routes import wishlists
from app.routes import reviews
from app.routes import coupons
from app.routes import returns
from app.routes import notifications


from app.database import Base, engine
from app import models


Base.metadata.create_all(
    bind=engine,
    tables=[
        table
        for table in Base.metadata.tables.values()
        if table.name
        not in {
            models.ProductImageCleanup.__tablename__,
            models.ProductImageCleanupRequeueAudit.__tablename__,
            models.Wishlist.__tablename__,
            models.WishlistItem.__tablename__,
            models.ProductReview.__tablename__,
            models.Coupon.__tablename__,
            models.CouponRedemption.__tablename__,
            models.OrderStatusEvent.__tablename__,
            models.ReturnRequest.__tablename__,
            models.Notification.__tablename__,
        }
    ],
)

# Initialize FastAPI application
app = FastAPI(
    title="NexCart API",
    description="Backend API for the E-Commerce Website",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)

#Register product routes
app.include_router(products.router)
app.include_router(auth.router)
app.include_router(vendors.router)
app.include_router(admin.router)
app.include_router(cart.router)
app.include_router(orders.router)
app.include_router(payments.router)
app.include_router(refunds.router)
app.include_router(wishlists.router)
app.include_router(reviews.public_router)
app.include_router(reviews.router)
app.include_router(coupons.router)
app.include_router(returns.router)
app.include_router(notifications.router)

# Root endpoint
@app.get("/")
def home():
    return {
        "message": "Welcome to NexCart E-Commerce API",
        "status": "Running successfully"
    }

# Health check endpoint
@app.get("/health")
def health_check():
    return {
        "status": "Healthy"
    }
