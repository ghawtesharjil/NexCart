from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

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
from app.routes import chat
from app.routes import health


from app.database import Base, engine
from app import models
from app.core.cors import configure_cors
from app.core.csrf import CSRFMiddleware


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    try:
        yield
    finally:
        engine.dispose()


Base.metadata.create_all(
    bind=engine,
    tables=[
        table
        for table in Base.metadata.tables.values()
        if table.name
        not in {
            models.ProductEmbedding.__tablename__,
            models.ProductKnowledge.__tablename__,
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
            models.ChatSession.__tablename__,
            models.ChatMessage.__tablename__,
            models.ChatRateLimit.__tablename__,
            models.RazorpayWebhookEvent.__tablename__,
        }
    ],
)

# Initialize FastAPI application
app = FastAPI(
    title="NexCart API",
    description="Backend API for the E-Commerce Website",
    version="1.0.0",
    lifespan=lifespan,
)
app.add_middleware(CSRFMiddleware)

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
app.include_router(chat.router)
app.include_router(health.router)

# Root endpoint
@app.get("/")
def home():
    return {
        "message": "Welcome to NexCart E-Commerce API",
        "status": "Running successfully"
    }

# Wrap the complete application so CORS headers are also present on unhandled errors.
app = configure_cors(app, allow_credentials=True)
