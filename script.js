
// Fallback list - the real list is loaded from the backend (/api/products)
let PRODUCTS = [
    {id:1,name:"Basmati Rice",category:"Staples",price:82,unit:"kg",emoji:"🍚",tag:"Bestseller",color:"#f2e8d3"},
    {id:2,name:"Sugar",category:"Staples",price:46,unit:"kg",emoji:"🍬",tag:"Daily Essential",color:"#f3e9df"},
    {id:3,name:"Wheat Atta",category:"Staples",price:48,unit:"kg",emoji:"🌾",tag:"Fresh Stock",color:"#eee2c9"},
    {id:4,name:"Toor Dal",category:"Staples",price:135,unit:"kg",emoji:"🫘",tag:"Popular",color:"#f4e6c9"},
    {id:5,name:"Red Chilli Powder",category:"Spices",price:36,unit:"100 g",emoji:"🌶️",tag:"Spicy",color:"#f3dfd4"},
    {id:6,name:"Turmeric Powder",category:"Spices",price:28,unit:"100 g",emoji:"🟡",tag:"Kitchen Pick",color:"#f3edce"},
    {id:7,name:"Fresh Eggs",category:"Dairy",price:7,unit:"piece",emoji:"🥚",tag:"Daily Fresh",color:"#f1e7d8"},
    {id:8,name:"Milk",category:"Dairy",price:34,unit:"500 ml",emoji:"🥛",tag:"Everyday",color:"#e5edf0"},
    {id:9,name:"Butter Cookies",category:"Snacks",price:30,unit:"pack",emoji:"🍪",tag:"Tea Time",color:"#f2e3c8"},
    {id:10,name:"Potato Chips",category:"Snacks",price:20,unit:"pack",emoji:"🥔",tag:"Crunchy",color:"#f0e7c9"},
    {id:11,name:"Mustard Oil",category:"Staples",price:155,unit:"litre",emoji:"🫙",tag:"Pantry Staple",color:"#f2e8c9"},
    {id:12,name:"Tea Leaves",category:"Snacks",price:95,unit:"250 g",emoji:"🍵",tag:"Chai Favourite",color:"#e7e9d8"}
];

const money = n => "₹" + Number(n).toLocaleString("en-IN");

const $ = selector => document.querySelector(selector);

let cart = JSON.parse(localStorage.getItem("ok_cart") || "{}");

// Orders now live in the database (SQLite) and are loaded from the backend
let orders = [];

let activeCategory = "All";

function saveData() {
    localStorage.setItem("ok_cart", JSON.stringify(cart));
}

// BACKEND API

const API = location.protocol === "file:"
    ? "http://127.0.0.1:8000/api"
    : "/api";

async function api(path, options = {}) {

    let response;

    try {
        response = await fetch(API + path, {
            headers: {"Content-Type": "application/json"},
            ...options
        });
    } catch (err) {
        throw new Error("Cannot reach the server. Is the backend running?");
    }

    let data = null;

    try { data = await response.json(); } catch (err) {}

    if(!response.ok) {
        throw new Error(
            (data && data.detail) || "Something went wrong. Please try again."
        );
    }

    return data;
}

function formatDate(iso) {
    return new Date(iso).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function fromServer(order) {
    return {...order, date: formatDate(order.date)};
}

async function loadProducts() {

    try {
        const list = await api("/products");
        if(Array.isArray(list) && list.length) PRODUCTS = list;
    } catch (err) {
        console.warn("Using built-in product list:", err.message);
    }
}

async function loadOrders() {

    try {
        orders = (await api("/orders")).map(fromServer);
        renderDashboard();
    } catch (err) {
        notify(err.message);
    }
}

let toastTimer;

function notify(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2300);
}


// NAVIGATION

function goTo(page) {

    document.querySelectorAll(".page").forEach(section => {
        section.classList.toggle(
            "active",
            section.id === "page-" + page
        );
    });

    document.querySelectorAll(".nav-link").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    $("#navbar").classList.remove("open");
    $("#menuToggle").setAttribute("aria-expanded", "false");
    $("#menuToggle").setAttribute("aria-label", "Open navigation");

    window.scrollTo({top:0,behavior:"smooth"});

    if(page === "dashboard") {
        renderDashboard();
        loadOrders();
    }
}


// PRODUCT DISPLAY

function productCard(p) {

    return `
        <article class="product-card">

            <div class="product-visual"
                 style="background:${p.color}">

                <span class="product-tag">${p.tag}</span>
                <span class="product-emoji">${p.emoji}</span>

            </div>

            <div class="product-info">

                <h3>${p.name}</h3>

                <p>${p.category} · ${p.unit}</p>

                <div class="product-bottom">

                    <span class="product-price">
                        ${money(p.price)}
                        <small> / ${p.unit}</small>
                    </span>

                    <button class="add-button"
                            data-add="${p.id}"
                            aria-label="Add ${p.name} to cart">
                        +
                    </button>

                </div>
            </div>
        </article>
    `;
}

function renderProducts() {

    $("#featuredProducts").innerHTML =
        PRODUCTS.slice(0,4).map(productCard).join("");

    const search = ($("#productSearch")?.value || "")
        .trim().toLowerCase();

    const filtered = PRODUCTS.filter(p => {

        const categoryMatch =
            activeCategory === "All" ||
            p.category === activeCategory;

        const searchMatch =
            p.name.toLowerCase().includes(search) ||
            p.category.toLowerCase().includes(search);

        return categoryMatch && searchMatch;
    });

    $("#shopProducts").innerHTML =
        filtered.map(productCard).join("");

    $("#resultCount").textContent =
        `Showing ${filtered.length} of ${PRODUCTS.length} products`;

    $("#noProducts").classList.toggle(
        "hidden",
        filtered.length !== 0
    );
}


// CART FUNCTIONS

function addToCart(id) {

    cart[id] = (cart[id] || 0) + 1;

    saveData();
    renderCart();

    notify("Product added to cart!");
}

function changeQuantity(id, amount) {

    cart[id] = (cart[id] || 0) + amount;

    if(cart[id] <= 0) {
        delete cart[id];
    }

    saveData();
    renderCart();
}

function cartCount() {

    return Object.values(cart)
        .reduce((sum, quantity) => sum + quantity, 0);
}

function renderCart() {

    const entries = Object.entries(cart)
        .filter(([,quantity]) => quantity > 0)
        .map(([id,quantity]) => ({
            product: PRODUCTS.find(p => p.id === Number(id)),
            quantity
        }))
        .filter(item => item.product);

    const total = entries.reduce(
        (sum,item) =>
            sum + item.product.price * item.quantity,
        0
    );

    const count = cartCount();
    $("#cartCount").textContent = count;
    $("#openCart").setAttribute("aria-label", `Open shopping cart, ${count} ${count === 1 ? "item" : "items"}`);

    $("#cartItems").innerHTML = entries.map(item => `

        <div class="cart-row">

            <div class="cart-thumb">
                ${item.product.emoji}
            </div>

            <div>
                <strong>${item.product.name}</strong>

                <small>
                    ${money(item.product.price)}
                </small>

                <div class="qty-control">

                    <button data-qty="${item.product.id}"
                            data-delta="-1"
                            aria-label="Remove one ${item.product.name}">−</button>

                    <span>${item.quantity}</span>

                    <button data-qty="${item.product.id}"
                            data-delta="1"
                            aria-label="Add one ${item.product.name}">+</button>

                </div>
            </div>

            <strong>
                ${money(item.product.price * item.quantity)}
            </strong>

        </div>

    `).join("");

    $("#cartEmpty").classList.toggle(
        "hidden",
        entries.length > 0
    );

    $("#cartFooter").classList.toggle(
        "hidden",
        entries.length === 0
    );

    $("#cartSubtotal").textContent = money(total);
    $("#checkoutTotal").textContent = money(total);
}

function openCart() {

    renderCart();

    $("#cartDrawer").classList.add("open");
    $("#cartDrawer").setAttribute("aria-hidden", "false");
    $("#cartOverlay").classList.add("show");
    $("#closeCart").focus();
}

function closeCart() {

    $("#cartDrawer").classList.remove("open");
    $("#cartDrawer").setAttribute("aria-hidden", "true");
    $("#cartOverlay").classList.remove("show");
}


// CHECKOUT

function showCheckout() {

    if(cartCount() === 0) {
        notify("Your cart is empty!");
        return;
    }

    closeCart();

    $("#checkoutModal").classList.remove("hidden");
    $("#checkoutModal").setAttribute("aria-hidden", "false");
    $("#checkoutModal input[name='customer']").focus();
}

function hideCheckout() {
    $("#checkoutModal").classList.add("hidden");
    $("#checkoutModal").setAttribute("aria-hidden", "true");
}

async function placeOrder(e) {

    e.preventDefault();

    const form = new FormData(e.target);
    const submitButton = e.target.querySelector("button[type='submit']");

    const payload = {
        customer: form.get("customer"),
        phone: form.get("phone"),
        address: form.get("address"),
        payment: form.get("payment"),
        items: Object.entries(cart).map(([id, quantity]) => ({
            product_id: Number(id),
            quantity: quantity
        }))
    };

    submitButton.disabled = true;

    try {

        const saved = fromServer(await api("/orders", {
            method: "POST",
            body: JSON.stringify(payload)
        }));

        orders.unshift(saved);

        cart = {};

        saveData();
        renderCart();

        hideCheckout();

        e.target.reset();

        goTo("dashboard");

        notify("Order " + saved.id + " placed successfully!");

    } catch (err) {

        notify(err.message);

    } finally {

        submitButton.disabled = false;
    }
}


// DASHBOARD

function renderDashboard() {

    const total = orders.reduce(
        (sum,o) => sum + o.total, 0
    );

    const paid = orders.reduce(
        (sum,o) => sum + o.paid, 0
    );

    const due = total - paid;

    const dueCount = orders.filter(
        o => o.payment !== "Paid"
    ).length;

    const cards = [

        ["🧾","Total Orders",orders.length],
        ["💰","Total Order Value",money(total)],
        ["✓","Amount Received",money(paid)],
        ["📒","Outstanding Dues",money(due)]

    ];

    $("#summaryCards").innerHTML = cards.map(card => `

        <div class="summary-card">

            <span>${card[0]}</span>
            <small>${card[1]}</small>
            <strong>${card[2]}</strong>

            ${card[1] === "Outstanding Dues"
                ? `<small>${dueCount} orders with balance</small>`
                : ""}

        </div>

    `).join("");

    const filter = $("#orderFilter").value;

    const filtered = orders.filter(o => {

        if(filter === "due") return o.payment !== "Paid";

        if(filter === "paid") return o.payment === "Paid";

        if(filter === "pending") return o.delivery !== "Delivered";

        if(filter === "delivered") return o.delivery === "Delivered";

        return true;
    });

    const orderMarkup = filtered.map(o => `

        <tr>

            <td>${o.date}</td>

            <td>
                <strong>${o.id}</strong><br>
                ${o.customer}
            </td>

            <td>${o.items}</td>

            <td><strong>${money(o.total)}</strong></td>

            <td>${money(o.paid)}</td>

            <td>
                <span class="status ${o.payment === "Paid" ? "paid" : "due"}">
                    ${o.payment === "Paid"
                        ? "Paid"
                        : "Due: " + money(o.total-o.paid)}
                </span>
            </td>

            <td>
                <span class="status ${
                    o.delivery === "Delivered"
                    ? "delivered"
                    : o.delivery === "Out for delivery"
                    ? "progress"
                    : "pending"
                }">
                    ${o.delivery}
                </span>
            </td>

            <td>

                ${o.payment !== "Paid"
                    ? `<button class="table-action"
                        data-paid="${o.id}">
                        Mark Paid
                       </button>`
                    : ""}

                ${o.delivery !== "Delivered"
                    ? `<button class="table-action"
                        data-delivery="${o.id}">
                        Update Delivery
                       </button>`
                    : ""}

            </td>

        </tr>

    `).join("");

    $("#ordersTable").innerHTML = orderMarkup;
    $("#orderCards").innerHTML = filtered.map(o => `
        <article class="order-card">
            <div class="order-card-head">
                <strong>${o.id}</strong>
                <span>${o.date}</span>
            </div>
            <p class="order-card-items"><strong>${o.customer}</strong><br>${o.items}</p>
            <div class="order-card-meta">
                <span>Total: <strong>${money(o.total)}</strong></span>
                <span>Paid: ${money(o.paid)}</span>
                <span>${o.payment === "Paid" ? "Paid" : "Due: " + money(o.total-o.paid)}</span>
                <span>${o.delivery}</span>
            </div>
            <div class="order-card-actions">
                ${o.payment !== "Paid" ? `<button class="table-action" data-paid="${o.id}">Mark Paid</button>` : ""}
                ${o.delivery !== "Delivered" ? `<button class="table-action" data-delivery="${o.id}">Update Delivery</button>` : ""}
            </div>
        </article>
    `).join("");

    $("#noOrders").classList.toggle(
        "hidden",
        filtered.length !== 0
    );
}


// UPDATE PAYMENT STATUS

async function updatePayment(id) {

    try {

        const updated = fromServer(
            await api(`/orders/${id}/paid`, {method: "PATCH"})
        );

        orders = orders.map(o => o.id === id ? updated : o);
        renderDashboard();

        notify(id + " marked as paid (demo).");

    } catch (err) {
        notify(err.message);
    }
}


// UPDATE DELIVERY STATUS

async function updateDelivery(id) {

    try {

        const updated = fromServer(
            await api(`/orders/${id}/delivery`, {method: "PATCH"})
        );

        orders = orders.map(o => o.id === id ? updated : o);
        renderDashboard();

        notify("Delivery status updated!");

    } catch (err) {
        notify(err.message);
    }
}


// EVENT LISTENERS

document.addEventListener("click", e => {

    const add = e.target.closest("[data-add]");

    if(add) {
        addToCart(Number(add.dataset.add));
    }

    const qty = e.target.closest("[data-qty]");

    if(qty) {
        changeQuantity(
            Number(qty.dataset.qty),
            Number(qty.dataset.delta)
        );
    }

    const page = e.target.closest("[data-page]");

    if(page) {
        e.preventDefault();
        goTo(page.dataset.page);
    }

    const go = e.target.closest("[data-go]");

    if(go) {
        goTo(go.dataset.go);
    }

    const category = e.target.closest("[data-category]");

    if(category) {

        activeCategory = category.dataset.category;

        goTo("shop");
        updateFilters();
        renderProducts();
    }

    const filter = e.target.closest("[data-filter]");

    if(filter) {

        activeCategory = filter.dataset.filter;

        updateFilters();
        renderProducts();
    }

    const paid = e.target.closest("[data-paid]");

    if(paid) {
        updatePayment(paid.dataset.paid);
    }

    const delivery = e.target.closest("[data-delivery]");

    if(delivery) {
        updateDelivery(delivery.dataset.delivery);
    }

});

function updateFilters() {

    document.querySelectorAll(".filter-chip").forEach(button => {

        button.classList.toggle(
            "active",
            button.dataset.filter === activeCategory
        );

    });

}


// SEARCH AND FILTER

$("#productSearch").addEventListener("input", renderProducts);

$("#orderFilter").addEventListener("change", renderDashboard);


// CART EVENTS

$("#openCart").addEventListener("click", openCart);
$("#closeCart").addEventListener("click", closeCart);
$("#cartOverlay").addEventListener("click", closeCart);

$("#continueShopping").addEventListener("click", () => {

    closeCart();
    goTo("shop");

});

$("#checkoutButton").addEventListener("click", showCheckout);


// CHECKOUT EVENTS

$("#closeCheckout").addEventListener("click", hideCheckout);

$("#checkoutModal").addEventListener("click", e => {

    if(e.target.id === "checkoutModal") {
        hideCheckout();
    }

});

$("#checkoutForm").addEventListener("submit", placeOrder);


// MOBILE NAVIGATION

$("#menuToggle").addEventListener("click", () => {

    const isOpen = $("#navbar").classList.toggle("open");
    $("#menuToggle").setAttribute("aria-expanded", String(isOpen));
    $("#menuToggle").setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");

});

document.addEventListener("keydown", e => {

    if(e.key === "Escape") {
        closeCart();
        hideCheckout();
    }

});


// INITIALIZE WEBSITE

$("#year").textContent = new Date().getFullYear();

renderProducts();
renderCart();
renderDashboard();

loadProducts().then(() => {
    renderProducts();
    renderCart();
});

loadOrders();
