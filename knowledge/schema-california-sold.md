# Schema: california_sold (closed sales)

Closed California transactions. 98,552 rows and 46 columns in the October 2026 import. Column names follow the RESO Data Dictionary standard. Used for market stats (Week 5), value benchmarks (Week 7) and sold history.

## Key columns

- **ListingKey**: numeric ID of the sale. Matches rets_property.L_ListingID when the same home was listed again: `CAST(r.L_ListingID AS UNSIGNED) = cs.ListingKey`.
- **ClosePrice**: final sale price in dollars.
- **CloseDate**: sale date stored as TEXT (VARCHAR) like 2026-05-14, not a real DATE. Always convert it with `STR_TO_DATE(CloseDate, '%Y-%m-%d')` before comparing dates.
- **ListPrice** and **OriginalListPrice**: last asking price and first asking price. Sale-to-list ratio = ClosePrice / ListPrice.
- **DaysOnMarket**: days from listing to contract.
- **PropertyType**: Residential, ResidentialLease (rentals), Land and others. Market stats use Residential only, so monthly rents are never mixed with sale prices.
- **PropertySubType**: Condominium, SingleFamilyResidence, Townhouse and so on. Same values as rets_property.L_Type_.
- **LivingArea**: square feet. Price per square foot = ClosePrice / LivingArea.
- **BedroomsTotal**, **BathroomsTotalInteger**, **YearBuilt**: home details.
- **City**, **PostalCode**, **UnparsedAddress**: location.
- **ListAgentFullName**, **ListOfficeName**, **BuyerOfficeName**: agents and offices on the deal.

## Data quality rules

- Close dates in this export start in March 2026. A "last 12 months" report really covers fewer months, and the report says so.
- Some close dates are typos far in the future (for example 2072). Always filter `CloseDate <= CURDATE()`.
- Some rows have a $1 or $0 price or 0 square feet. Prices are kept between $10,000 and $100,000,000, and living area between 200 and 50,000 sqft.
- Medians are used instead of averages because a few very expensive sales pull averages up.
- Only group results (medians, counts) leave the database for benchmarks, not individual sales lists, except for the 3 most recent comps shown to a user.

## Joining the two tables

There are two ways to connect an active listing in rets_property with sales in california_sold:

- Same property: `CAST(r.L_ListingID AS UNSIGNED) = cs.ListingKey`. Used for a home's sold history ("Last sold $1,100,000 in May 2026").
- Same area: match on city and ZIP (`r.L_City = cs.City AND r.L_Zip = cs.PostalCode`) plus the same type (`r.L_Type_ = cs.PropertySubType`). Used for market stats and value benchmarks, where you compare a listing with similar recent sales nearby.
