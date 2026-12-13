# RESO and Trestle field notes

## What RESO is

RESO (Real Estate Standards Organization) publishes the Data Dictionary, a shared set of field names and values for MLS data, so different MLSs describe listings the same way. Examples of RESO standard field names: ListingKey, ListPrice, ClosePrice, CloseDate, StandardStatus, PropertyType, PropertySubType, LivingArea, BedroomsTotal, DaysOnMarket, PostalCode.

## What Trestle is

Trestle is CoreLogic's platform for delivering MLS data to brokers and technology vendors through the RESO Web API. Feeds from Trestle use RESO Data Dictionary names. Access is licensed per MLS, and display rules (IDX rules) control what can be shown publicly, such as requiring the listing brokerage name on each listing.

## Legacy names vs RESO names in this project

The two tables in this project come from different sources:

- rets_property uses legacy RETS/IDX names: L_SystemPrice (list price), L_Keyword2 (bedrooms), LM_Dec_3 (bathrooms), LM_Int2_3 (square feet), L_Type_ (property sub type), L_Zip (postal code).
- california_sold uses RESO names: ListPrice, BedroomsTotal, BathroomsTotalInteger, LivingArea, PropertySubType, PostalCode.

Mapping used by the assistant:

- L_SystemPrice ↔ ListPrice
- L_Keyword2 ↔ BedroomsTotal
- LM_Dec_3 ↔ BathroomsTotalInteger (sold side is a whole number)
- LM_Int2_3 ↔ LivingArea
- L_Type_ ↔ PropertySubType
- L_Zip ↔ PostalCode
- L_City ↔ City
- L_ListingID ↔ ListingKey (after CAST to a number)

## StandardStatus values

Common RESO StandardStatus values: Active, Active Under Contract, Pending, Closed, Expired, Withdrawn, Canceled, Hold, Coming Soon. This project's active table mostly holds Active and Pending.

## IDX display rules (general)

IDX rules let brokers show other brokers' listings on their sites. They usually require showing the listing brokerage, a data source notice and an update date, and they limit bulk copying. That is one reason the assistant caps results at 50 rows and never exports the full table.
