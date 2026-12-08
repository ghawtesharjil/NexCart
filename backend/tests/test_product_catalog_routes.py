from decimal import Decimal
import unittest
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.models import Product, User
from app.routes.products import get_product_catalog, get_product_categories
from app.schemas import ProductCatalogResponse, ProductCategoryResponse


class ProductCatalogRouteTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.approved_vendor = self.add_vendor()

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def add_vendor(
        self,
        *,
        status: str | None = "approved",
        active: bool = True,
        role: str = "vendor",
    ) -> User:
        vendor = User(
            full_name="Catalog test seller",
            email=f"{uuid4().hex}@example.test",
            hashed_password="test-hash",
            role=role,
            is_active=active,
            vendor_status=status,
        )
        self.session.add(vendor)
        self.session.commit()
        self.session.refresh(vendor)
        return vendor

    def add_product(
        self,
        name: str,
        category: str,
        price: Decimal,
        stock: int,
        description: str | None = None,
        vendor: User | None = None,
    ) -> Product:
        product = Product(
            name=name,
            category=category,
            price=price,
            stock=stock,
            description=description,
            vendor_id=(vendor or self.approved_vendor).id,
        )
        self.session.add(product)
        self.session.commit()
        self.session.refresh(product)
        return product

    def search(
        self,
        *,
        q: str | None = None,
        category: str | None = None,
        min_price: Decimal | None = None,
        max_price: Decimal | None = None,
        in_stock: bool | None = None,
        sort: str = "relevance",
        page: int = 1,
        page_size: int = 24,
        product_ids: list[int] | None = None,
    ) -> ProductCatalogResponse:
        result = get_product_catalog(
            q=q,
            category=category,
            min_price=min_price,
            max_price=max_price,
            in_stock=in_stock,
            sort=sort,
            page=page,
            page_size=page_size,
            product_ids=product_ids,
            db=self.session,
        )
        return ProductCatalogResponse.model_validate(result)

    def test_search_matches_name_category_and_description_literally(self):
        name_match = self.add_product(
            "Green kettle",
            "Kitchen",
            Decimal("24.50"),
            3,
            "Whistling tea kettle",
        )
        category_match = self.add_product(
            "Wooden spoon",
            "Kitchen accessories",
            Decimal("8.00"),
            5,
            "Hand-finished cooking utensil",
        )
        description_match = self.add_product(
            "Desk set",
            "Office",
            Decimal("18.00"),
            1,
            "A green kettle shaped pencil holder",
        )

        self.assertEqual(
            [item.id for item in self.search(q="green kettle").items],
            [name_match.id, description_match.id],
        )
        self.assertEqual(
            [item.id for item in self.search(q="Kitchen").items],
            [name_match.id, category_match.id],
        )
        self.assertEqual(self.search(q="%").total, 0)

    def test_catalog_filters_before_sorting_and_pagination(self):
        self.add_product("Laptop", "Electronics", Decimal("999.00"), 4)
        phone = self.add_product(
            "Phone", "Electronics", Decimal("499.00"), 0
        )
        self.add_product("Mug", "Home", Decimal("12.00"), 2)

        result = self.search(
            category="electronics",
            min_price=Decimal("400"),
            max_price=Decimal("1000"),
            in_stock=True,
            sort="price_asc",
        )

        self.assertEqual(result.total, 1)
        self.assertEqual(len(result.items), 1)
        self.assertEqual(result.items[0].name, "Laptop")
        self.assertNotIn(phone.id, {item.id for item in result.items})

    def test_sorting_and_out_of_range_pages_are_deterministic(self):
        products = [
            self.add_product(
                f"Product {price}",
                "Catalog",
                Decimal(price),
                1,
            )
            for price in ("1.00", "2.00", "3.00", "4.00", "5.00")
        ]

        first_page = self.search(sort="price_asc", page=1, page_size=2)
        second_page = self.search(sort="price_asc", page=2, page_size=2)
        beyond_last_page = self.search(
            sort="price_asc",
            page=900,
            page_size=2,
        )

        self.assertEqual(first_page.total, 5)
        self.assertEqual(first_page.total_pages, 3)
        self.assertEqual(first_page.page, 1)
        self.assertEqual(
            [item.id for item in first_page.items],
            [products[0].id, products[1].id],
        )
        self.assertEqual(
            [item.id for item in second_page.items],
            [products[2].id, products[3].id],
        )
        self.assertEqual(beyond_last_page.page, 3)
        self.assertEqual([item.id for item in beyond_last_page.items], [products[4].id])

    def test_product_id_filter_is_limited_to_public_listings(self):
        visible = self.add_product(
            "Visible listing",
            "Home",
            Decimal("10"),
            1,
        )
        pending_vendor = self.add_vendor(status="pending")
        hidden = self.add_product(
            "Pending listing",
            "Home",
            Decimal("10"),
            1,
            vendor=pending_vendor,
        )

        result = self.search(product_ids=[visible.id, hidden.id, visible.id])

        self.assertEqual(result.total, 1)
        self.assertEqual([item.id for item in result.items], [visible.id])

    def test_categories_only_include_active_approved_vendor_products(self):
        self.add_product("First kettle", "Kitchen", Decimal("12"), 1)
        self.add_product("Second kettle", "Kitchen", Decimal("18"), 2)
        self.add_product("Lamp", "Home", Decimal("20"), 1)
        self.add_product(
            "Pending listing",
            "Hidden category",
            Decimal("8"),
            1,
            vendor=self.add_vendor(status="pending"),
        )

        categories = [
            ProductCategoryResponse.model_validate(item)
            for item in get_product_categories(db=self.session)
        ]

        self.assertEqual(
            [(category.name, category.count) for category in categories],
            [("Home", 1), ("Kitchen", 2)],
        )

    def test_in_stock_false_and_invalid_price_range(self):
        out_of_stock = self.add_product(
            "Unavailable",
            "Home",
            Decimal("15"),
            0,
        )
        self.add_product("Available", "Home", Decimal("20"), 2)

        result = self.search(in_stock=False)
        self.assertEqual([item.id for item in result.items], [out_of_stock.id])

        with self.assertRaises(HTTPException) as error:
            self.search(
                min_price=Decimal("20"),
                max_price=Decimal("10"),
            )
        self.assertEqual(error.exception.status_code, 422)


if __name__ == "__main__":
    unittest.main()
