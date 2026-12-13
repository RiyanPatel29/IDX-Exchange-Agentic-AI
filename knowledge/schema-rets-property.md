# Schema: rets_property (active listings)

Active and pending California listings from the IDX feed. 55,212 rows and 126 columns in the October 2026 import. Column names are legacy IDX/RETS names (L_ prefix), not RESO standard names. This document annotates the columns the assistant uses.

## Identity and address

- **L_ListingID**: the listing's internal ID (text). Joins to california_sold.ListingKey after converting to a number: `CAST(L_ListingID AS UNSIGNED) = ListingKey`.
- **L_DisplayId**: the MLS number shown to people (for example OC1001). Shown on property cards as "MLS#".
- **L_Address**: street address.
- **L_City**: city name, for example Irvine or Los Angeles. Used for every city filter.
- **L_Zip**: 5-digit ZIP code. Used for ZIP-level value benchmarks.
- **LMD_MP_Latitude / LMD_MP_Longitude**: map coordinates.

## Price, size and rooms

- **L_SystemPrice**: current list price in dollars. All budget filters use this column.
- **L_Keyword2**: number of bedrooms. A search for "3 bed" means L_Keyword2 >= 3.
- **LM_Dec_3**: number of bathrooms (decimal, so 2.5 means two full and one half bath).
- **LM_Int2_3**: living area in square feet. Price per square foot = L_SystemPrice / LM_Int2_3.
- **YearBuilt**: year the home was built.

## Type and status

- **L_Type_**: property type, for example Condominium, SingleFamilyResidence, Townhouse. Uses the same values as california_sold.PropertySubType.
- **L_Status** and **StandardStatus**: listing status (Active, Pending). The assistant only shows Active listings.
- **DaysOnMarket**: days since the listing went live.

## Features and fees

- **PoolPrivateYN**, **ViewYN**, **FireplaceYN**: "True" or "False" text flags.
- **AssociationFee**: monthly HOA fee in dollars. Blank or 0 means no HOA.
- **PhotoCount** and **L_Photos**: number of photos and the photo URL list.

## Description and agent

- **L_Remarks**: the listing agent's description. Week 6 embeds it for description search.
- **LA1_UserFirstName / LA1_UserLastName**: listing agent's name.
- **LO1_OrganizationName**: listing brokerage.

## Rules for using this table

- Every query uses ? placeholders, never string-built SQL.
- At most 50 listings are returned per query, and there is no bulk export.
- Filter to Active status unless the user asks about pending homes.
