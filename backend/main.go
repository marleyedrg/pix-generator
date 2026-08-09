package main

import "fmt"

func field(id string, value string) string {
	return fmt.Sprintf("%s%02d%s", id, len(value), value)
}

type Payload struct {
	Key         string `json:"key"`
	Amount      string `json:"amount"`
	Name        string `json:"name"`
	City        string `json:"city"`
	Description string `json:"description"`
	Reference   string `json:"reference"`
}

func buildPixPayload(
	key string,
	amount string,
	name string,
	city string,
) string {
	payload := ""

	// Payload Format Indicator
	payload += field("00", "01")

	// Merchant Account Information
	merchantAccount := ""

	merchantAccount += field("00", "br.gov.bcb.pix")
	merchantAccount += field("01", key)

	payload += field("26", merchantAccount)

	// Merchant Category Code
	payload += field("52", "0000")

	// Transaction Currency
	payload += field("53", "986")

	// Amount
	payload += field("54", amount)

	// Country
	payload += field("58", "BR")

	// Merchant Name
	payload += field("59", name)

	// Merchant City
	payload += field("60", city)

	additionalData := ""

	additionalData += field("05", "***")

	payload += field("62", additionalData)

	// Reserve the CRC field.
	payload += "6304"

	crc := crc16(payload)

	// uppercase hexadecimal, minimum width of 4 characters
	payload += fmt.Sprintf("%04X", crc)

	return payload
}

func main() {
	fmt.Println()
}
