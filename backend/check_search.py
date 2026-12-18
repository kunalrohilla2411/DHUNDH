"""Opt-in, paced checks against the configured Photon instance."""

from app.providers import providers, Search
import asyncio, uuid


async def main():
    for text in [
        "Narnaul, Haryana",
        "Kotputli, Rajasthan",
        "Neem Ka Thana",
        "Jaipur Railway Station",
        "Delhi Airport",
        "Behror",
        "Aligarh",
        "Mumbai",
        "Bengaluru",
        "Goa",
        "नारनौल",
        "जयपुर",
    ]:
        rows = await providers["open"].search(
            Search(provider="open", input=text, token=uuid.uuid4())
        )
        print(
            ascii(text),
            len(rows),
            ascii([(x["name"], x["kind"]) for x in rows[:3]]),
            flush=True,
        )


if __name__ == "__main__":
    asyncio.run(main())
